import {
  generateSummary,
  summaryDto,
  SummaryValidationError,
  type SummaryPrompt,
  type SummaryResult,
  type SummarySource,
} from '@api/domains/community/summary';
import { z } from 'zod';
import {
  BATCH_SIZE,
  koreanDate,
  MODEL,
  receipt,
  type Receipt,
  type Inference,
  type NoticeClaim,
  type TokenUsage,
} from './contract';
import { listNotices, type Notice } from './feed';

// Keep the displayed edition within the live listing so withdrawals are distinguishable from a date rollover.
export async function snapshot(
  latest: number,
  now: number,
  list = listNotices,
  firstPage = 1,
  since = koreanDate(now),
) {
  const notices = new Map<number, Omit<Notice, 'updatedAt'>>();
  for (let page = firstPage; page < firstPage + 10; page++) {
    const { notices: rows, hasMore } = await list(page);
    let complete = false;
    for (const { updatedAt: _updatedAt, ...row } of rows) {
      if (row.registeredAt < since && (!latest || row.id <= latest)) {
        complete = true;
        if (notices.size >= BATCH_SIZE) continue;
      }
      if (!notices.has(row.id)) notices.set(row.id, row);
    }
    if (!hasMore || (complete && (latest > 0 || notices.size >= BATCH_SIZE))) {
      return { rows: [...notices.values()], nextPage: null };
    }
  }
  return { rows: [...notices.values()], nextPage: firstPage + 10 };
}

/** The month is a KST calendar month, not an ID interval. The aggregate contains gaps and promoted posts. */
export async function monthlyNotices(month: string, list = listNotices) {
  const found = new Map<number, Omit<Notice, 'updatedAt'>>();
  for (let page = 1; page <= 30; page++) {
    const { notices, hasMore } = await list(page);
    for (const { updatedAt: _updatedAt, ...row } of notices) {
      if (row.registeredAt.startsWith(`${month}-`) && !found.has(row.id)) found.set(row.id, row);
    }
    if (!hasMore || notices.some((row) => row.registeredAt < `${month}-01`)) return [...found.values()];
  }
  throw new Error('Incomplete notice month');
}

const item = z.strictObject({
  icon_key: z.enum(['CALENDAR', 'TARGET', 'LOCATION', 'ACTION', 'MONEY', 'NOTICE', 'DOCUMENT', 'DEFAULT']),
  text: z.string().trim().min(1).max(200),
});
export async function summarize(
  prompt: SummaryPrompt,
  record: (usage: TokenUsage | null) => void,
  infer: Inference,
): Promise<SummaryResult> {
  const content = await infer(
    {
      system: `${prompt.systemMessage}\nReturn only a JSON object in this exact shape: {"items":[{"icon_key":"NOTICE","text":"공지 내용 요약"}]}. Use only CALENDAR, TARGET, LOCATION, ACTION, MONEY, NOTICE, DOCUMENT, DEFAULT for icon_key. Return at most ${prompt.maxItems} items, preferably 1 to 3 concise sentences. For no reliable facts return {"items":[]}. No markdown, code fence, or extra keys.`,
      user: prompt.userMessage,
      maxTokens: 2048,
    },
    record,
  );
  const trimmed = content.trim();
  const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  let value: unknown;
  try {
    value = JSON.parse(fenced?.[1] ?? trimmed);
  } catch {
    throw new Error('Luna summary JSON invalid');
  }
  const parsed = z.strictObject({ items: z.array(item).max(prompt.maxItems) }).safeParse(value);
  if (!parsed.success) throw new Error('Luna summary shape invalid');
  return parsed.data;
}

export async function processNotice(
  job: Pick<NoticeClaim, 'id' | 'title' | 'runId'>,
  source: SummarySource,
  infer: Inference,
): Promise<Receipt> {
  const result: Receipt = {
    runId: job.runId,
    articleId: job.id,
    model: MODEL,
    fingerprint: source.fingerprint,
    status: 'FAILED',
    failure: 'SOURCE',
    items: [],
    usage: [],
  };
  if (source.articleId !== job.id || source.title !== job.title.normalize('NFC').trim()) return result;
  try {
    result.failure = 'INFERENCE';
    const summary = await generateSummary(source, 1, (prompt) => summarize(prompt, (u) => result.usage.push(u), infer));
    if (summary.skipped) {
      result.status = 'SKIPPED';
      result.failure = 'EMPTY';
    } else {
      result.items = summaryDto('SUCCESS', summary.lines).items;
      if (result.items.length) {
        result.failure = null;
        result.status = 'SUCCESS';
      } else result.failure = 'VALIDATION';
    }
  } catch (error) {
    if (error instanceof SummaryValidationError) result.failure = 'VALIDATION';
  }
  return receipt.parse(result);
}
