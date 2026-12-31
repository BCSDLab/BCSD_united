import { queryOptions } from '@tanstack/react-query';
import { createServerFn } from '@tanstack/react-start';
import { env } from 'cloudflare:workers';

import { readTodayNews } from './todayNews.server';
import { nextNewsRefreshMs } from './todayNewsSchedule';

const getTodayNews = createServerFn({ method: 'GET' }).handler(() => readTodayNews(env.DB, new Date()));

export const todayNewsQuery = queryOptions({
  queryKey: ['articles', 'today-news'],
  queryFn: () => getTodayNews(),
  staleTime: 60_000,
  refetchInterval: () => nextNewsRefreshMs(new Date()),
  retry: false,
});
