import { posterUrl } from '@koin/notice-source';
import { z } from 'zod';

export const MODEL = 'openai-codex/gpt-6-luna';
export const BATCH_SIZE = 5;
export const KST = 9 * 3600_000;
export const koreanDate = (now: number) => new Date(now + KST).toISOString().slice(0, 10);
export const isDailyDue = (now: number) => (now + KST) % 86_400_000 >= (18 * 60 + 30) * 60_000;

const id = z.int().positive().max(2147483647);
const counter = z.int().min(0).max(2_000_000);
export const usage = z
  .strictObject({
    inputTokens: counter,
    outputTokens: counter,
    cachedInputTokens: counter.nullable(),
    totalTokens: counter,
  })
  .refine((u) => u.inputTokens + u.outputTokens === u.totalTokens && (u.cachedInputTokens ?? 0) <= u.inputTokens);

export type TokenUsage = z.infer<typeof usage>;
export const notice = z.strictObject({
  id,
  boardId: z.literal([5, 6, 7, 8, 9, 12, 13]),
  title: z.string().trim().min(1).max(1000),
  registeredAt: z.iso.date(),
});
const portalBoard = z.literal([5, 6, 7]);
export const dailyRequest = z.strictObject({
  date: z.iso.date(),
  syncedAt: z.int().positive(),
});
export const batchSnapshot = z.strictObject({
  date: z.iso.date(),
  finishedAt: z.int().positive(),
  views: z
    .array(
      z.strictObject({
        boardId: portalBoard,
        post: id,
        title: z.string().trim().min(1).max(1000),
        hit: z.int().nonnegative(),
      }),
    )
    .max(1000),
});
export type PortalReport = z.infer<typeof dailyRequest> & Pick<z.infer<typeof batchSnapshot>, 'views'>;
export const summaryItems = z
  .array(z.strictObject({ icon: z.string().min(1).max(8), text: z.string().trim().min(1).max(200) }))
  .max(3);
export const claim = notice.extend({ runId: z.uuid() });
export type NoticeClaim = z.infer<typeof claim>;
export const monthKey = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/);
export const modelPrompt = z.strictObject({
  system: z.string().min(1).max(12_000),
  user: z.string().min(1).max(48_000),
  maxTokens: z.int().min(1).max(8192),
  poster: z
    .string()
    .max(2048)
    .refine((value) => posterUrl(value) === value)
    .optional(),
});
export type ModelPrompt = z.infer<typeof modelPrompt>;
export type Inference = (prompt: ModelPrompt, record: (usage: TokenUsage | null) => void) => Promise<string>;
export const modelRequest = z.strictObject({ id: z.uuid(), prompt: modelPrompt });
export const modelResponse = z.union([
  z.strictObject({ id: z.uuid(), content: z.string().max(64_000).nullable(), usage: usage.nullable() }),
  z.strictObject({
    id: z.uuid(),
    posterError: z.string().regex(/^POSTER_(?:HTTP_\d{3}|SOURCE|SIZE|REDIRECT|MEDIA|SIGNATURE|NETWORK)$/),
  }),
]);
export const receipt = z
  .strictObject({
    runId: z.uuid(),
    articleId: id,
    model: z.literal(MODEL),
    fingerprint: z
      .string()
      .regex(/^[a-f0-9]{64}$/)
      .nullable(),
    status: z.enum(['SUCCESS', 'FAILED', 'SKIPPED']),
    failure: z.enum(['SOURCE', 'EMPTY', 'INFERENCE', 'VALIDATION']).nullable(),
    items: summaryItems,
    usage: z.array(usage.nullable()).max(3),
  })
  .refine((r) =>
    r.status === 'SUCCESS'
      ? r.failure === null && r.fingerprint !== null && r.items.length > 0 && r.usage.length > 0
      : r.failure !== null && !r.items.length,
  );
export type Receipt = z.infer<typeof receipt>;
export const syncRequest = z.array(notice);

// Standard short-context API equivalent, not a Codex invoice. Cached reads are part of input.
// https://developers.openai.com/api/docs/models/gpt-6-luna (2026-12-30), nanodollars per token.
export function meter(calls: Receipt['usage']) {
  let input = 0,
    output = 0,
    cached = 0,
    unknown = 0;
  let hasCacheCounts = true;
  for (const call of calls) {
    if (!call) {
      unknown++;
      continue;
    }
    input += call.inputTokens;
    output += call.outputTokens;
    if (call.cachedInputTokens === null) hasCacheCounts = false;
    else cached += call.cachedInputTokens;
  }
  const measured = calls.length > unknown;
  return {
    input: measured ? input : null,
    output: measured ? output : null,
    cached: measured && hasCacheCounts ? cached : null,
    unknown,
    estimate: hasCacheCounts && !unknown ? (input - cached) * 100 + cached * 10 + output * 500 : null,
  };
}
