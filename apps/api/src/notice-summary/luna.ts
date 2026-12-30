import { spawn } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import type { SummaryPrompt, SummaryResult } from '@api/domains/community/summary';

import { MODEL, type TokenUsage } from './contract';

type GatewayTransport = (request: string) => Promise<string>;
const TIMEOUT_MS = 60_000;
const MAX_OUTPUT_BYTES = 128 * 1024;
const MAX_CONTENT_LENGTH = 32 * 1024;
const MAX_TOKENS = 2_048;
const ICONS: Record<string, true> = {
  CALENDAR: true,
  TARGET: true,
  LOCATION: true,
  ACTION: true,
  MONEY: true,
  NOTICE: true,
  DOCUMENT: true,
  DEFAULT: true,
};

function record(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object' && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : null;
}

function tokenCount(value: unknown): value is number {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0;
}

function usageFrom(value: unknown): TokenUsage | null {
  const usage = record(value);
  if (
    !usage ||
    !tokenCount(usage.prompt_tokens) ||
    !tokenCount(usage.completion_tokens) ||
    !tokenCount(usage.total_tokens)
  )
    return null;
  const details = usage.prompt_tokens_details === undefined ? null : record(usage.prompt_tokens_details);
  if (usage.prompt_tokens_details !== undefined && !details) return null;
  const cached = details?.cached_tokens;
  if (cached !== undefined && (!tokenCount(cached) || cached > usage.prompt_tokens)) return null;
  if (usage.prompt_tokens + usage.completion_tokens !== usage.total_tokens) return null;
  return {
    inputTokens: usage.prompt_tokens,
    outputTokens: usage.completion_tokens,
    cachedInputTokens: cached === undefined ? null : (cached as number),
    totalTokens: usage.total_tokens,
  };
}

function invokeGateway(request: string): Promise<string> {
  const { promise, resolve, reject } = Promise.withResolvers<string>();
  const child = spawn('omp', ['auth-gateway', 'stdio'], {
    shell: false,
    stdio: ['pipe', 'pipe', 'ignore'],
    timeout: TIMEOUT_MS,
    killSignal: 'SIGKILL',
  });
  const chunks: Buffer[] = [];
  let size = 0;
  let failed = false;
  const fail = () => {
    failed = true;
    child.kill('SIGKILL');
  };
  child.stdout.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > MAX_OUTPUT_BYTES) {
      fail();
    } else {
      chunks.push(chunk);
    }
  });
  child.stdin.on('error', fail);
  child.on('error', fail);
  child.on('close', (code, signal) => {
    if (failed || code !== 0 || signal !== null) {
      reject(new Error('Luna gateway transport failed'));
      return;
    }
    resolve(Buffer.concat(chunks, size).toString('utf8'));
  });
  child.stdin.end(`${request}\n`);
  return promise;
}

function parseEnvelope(raw: string, id: string): Record<string, unknown> {
  if (Buffer.byteLength(raw, 'utf8') > MAX_OUTPUT_BYTES) throw new Error('Luna gateway output invalid');
  const lines = raw.trim().split(/\r?\n/);
  if (lines.length !== 2) throw new Error('Luna gateway output invalid');
  let envelope: Record<string, unknown> | null;
  try {
    if (record(JSON.parse(lines[0]!))?.ready !== true) throw new Error('Invalid gateway header');
    envelope = record(JSON.parse(lines[1]!));
  } catch {
    throw new Error('Luna gateway output invalid');
  }
  const body = record(envelope?.body);
  if (envelope?.id !== id || envelope.status !== 200 || body?.model !== MODEL)
    throw new Error('Luna gateway response invalid');
  return body;
}

function parseContent(body: Record<string, unknown>): string {
  const choices = body.choices;
  const choice = Array.isArray(choices) && choices.length === 1 ? record(choices[0]) : null;
  const message = record(choice?.message);
  if (
    choice?.finish_reason !== 'stop' ||
    !message ||
    message.tool_calls != null ||
    message.function_call != null ||
    message.refusal != null ||
    typeof message.content !== 'string' ||
    message.content.length > MAX_CONTENT_LENGTH
  )
    throw new Error('Luna gateway response invalid');
  return message.content;
}

function parseSummary(content: string, maxItems: number): SummaryResult {
  const trimmed = content.trim();
  const fenced = /^```(?:json)?[ \t]*\r?\n([\s\S]*?)\r?\n```$/i.exec(trimmed);
  let value: unknown;
  try {
    value = JSON.parse(fenced ? fenced[1]! : trimmed);
  } catch {
    throw new Error('Luna summary JSON invalid');
  }
  const result = record(value);
  if (!result || Object.keys(result).length !== 1 || !Array.isArray(result.items) || result.items.length > maxItems)
    throw new Error('Luna summary shape invalid');
  for (const item of result.items) {
    const entry = record(item);
    if (
      !entry ||
      Object.keys(entry).length !== 2 ||
      typeof entry.icon_key !== 'string' ||
      ICONS[entry.icon_key] !== true ||
      typeof entry.text !== 'string' ||
      !entry.text.trim() ||
      entry.text.length > 200
    )
      throw new Error('Luna summary shape invalid');
  }
  return result as unknown as SummaryResult;
}

/** The optional transport provides an isolated test seam; normal callers use the stdio gateway. */
export async function inferNotice(
  prompt: SummaryPrompt,
  onUsage: (usage: TokenUsage | null) => void,
  transport: GatewayTransport = invokeGateway,
): Promise<SummaryResult> {
  const id = randomUUID();
  const request = JSON.stringify({
    id,
    path: '/v1/chat/completions',
    body: {
      model: MODEL,
      stream: false,
      reasoning_effort: 'low',
      messages: [
        {
          role: 'system',
          content: `${prompt.systemMessage}\nReturn only a JSON object in this exact shape: {"items":[{"icon_key":"NOTICE","text":"공지 내용 요약"}]}. Use only CALENDAR, TARGET, LOCATION, ACTION, MONEY, NOTICE, DOCUMENT, DEFAULT for icon_key. Return at most ${prompt.maxItems} items; use [] when there is nothing to summarize. No markdown, code fence, or extra keys.`,
        },
        { role: 'user', content: prompt.userMessage },
      ],
      max_tokens: MAX_TOKENS,
    },
  });
  let raw: string;
  try {
    raw = await transport(request);
  } catch {
    onUsage(null);
    throw new Error('Luna gateway transport failed');
  }
  let body: Record<string, unknown>;
  try {
    body = parseEnvelope(raw, id);
  } catch {
    onUsage(null);
    throw new Error('Luna gateway response invalid');
  }
  onUsage(usageFrom(body.usage));
  return parseSummary(parseContent(body), prompt.maxItems);
}
