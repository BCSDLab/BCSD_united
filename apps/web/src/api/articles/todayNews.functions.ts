import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';

import { readTodayNews } from './todayNews.server';

const getTodayNews = createServerFn({ method: 'GET' }).handler(() => readTodayNews(env.DB, new Date()));

export const todayNewsQuery = queryOptions({
  queryKey: ['articles', 'today-news'],
  queryFn: () => getTodayNews(),
  staleTime: 60_000,
  refetchInterval: 5 * 60_000,
  retry: false,
});
