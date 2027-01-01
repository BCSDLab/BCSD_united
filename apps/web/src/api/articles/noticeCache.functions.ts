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

export const getNoticeCache = createServerFn({ method: 'GET' })
  .validator(noticeRequest)
  .handler(({ data }) => readNoticeCache(env.DB, data));
