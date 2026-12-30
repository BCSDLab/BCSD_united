import { generateSummary, summaryDto, SummaryValidationError } from '@api/domains/community/summary';
import { BATCH_SIZE, koreanDate, MODEL, receipt, type Receipt } from './contract';
import { listNotices, readNoticeSource, type Notice } from './feed';
import { inferNotice } from './luna';

// Keep today's entire ranking window and catch up after downtime, without importing the historical archive.
export async function snapshot(latest: number, now: number, list = listNotices) {
  const today = koreanDate(now);
  const notices = new Map<number, Omit<Notice, 'updatedAt'>>();
  for (let page = 1; page <= 10; page++) {
    const { notices: rows, hasMore } = await list(page);
    let complete = false;
    for (const { updatedAt: _updatedAt, ...row } of rows) {
      if (row.registeredAt < today && (!latest || row.id <= latest)) {
        complete = true;
        if (notices.size >= BATCH_SIZE) continue;
      }
      if (!notices.has(row.id)) notices.set(row.id, row);
    }
    if (complete || !hasMore) return [...notices.values()];
  }
  throw new Error('Notice catch-up exceeds ten pages; cursor not advanced');
}

export async function processNotice(
  job: Omit<Notice, 'updatedAt'> & { runId: string },
  load = readNoticeSource,
  infer = inferNotice,
): Promise<Receipt> {
  const result: Receipt = {
    runId: job.runId,
    articleId: job.id,
    model: MODEL,
    fingerprint: null,
    status: 'FAILED',
    failure: 'SOURCE',
    items: [],
    usage: [],
  };
  try {
    const source = await load(job);
    if (source.title !== job.title.normalize('NFC').trim()) return result;
    result.fingerprint = source.fingerprint;
    result.failure = 'INFERENCE';
    const summary = await generateSummary(source, 1, (prompt) => infer(prompt, (usage) => result.usage.push(usage)));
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
