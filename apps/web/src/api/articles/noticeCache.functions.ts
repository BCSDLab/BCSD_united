import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';
import { z } from 'zod';

import { readNoticeCache } from './noticeCache.server';

const noticeRequest = z.object({
  id: z.int().positive(),
  boardId: z.int().positive(),
  title: z.string().trim().min(1).max(1000),
  sourceVersion: z.string().max(128).nullish(),
  bodyVersion: z.string().regex(/^[a-f0-9]{64}$/),
  fingerprint: z.string().regex(/^[a-f0-9]{64}$/),
  resourceVersion: z
    .string()
    .regex(/^[a-f0-9]{64}$/)
    .nullable(),
});

export type NoticeCacheRequest = z.infer<typeof noticeRequest>;

export const refreshNoticeCache = createServerFn({ method: 'GET' })
  .validator(noticeRequest)
  .handler(({ data }) => readNoticeCache(env.DB, data));

/** 첫 조회의 원문 식별자를 그대로 보관해 재확인할 때도 동일한 캐시만 읽는다. */
export async function getNoticeCache({ data }: { data: NoticeCacheRequest }) {
  return { data, cache: await refreshNoticeCache({ data }) };
}
