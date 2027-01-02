import { queryOptions, skipToken } from '@tanstack/react-query';

import type { NoticeCacheRequest } from './noticeCache.functions';
import type { NoticeCache } from './noticeCache.server';

/** Create once per detail view so shared query results never consume the next view's polling budget. */
export function createNoticePollingOptions() {
  let checks = 0;

  return (
    pendingNotice: NoticeCacheRequest | null,
    initialCache: NoticeCache | null,
    fetchCache: (request: NoticeCacheRequest) => Promise<NoticeCache | null>,
  ) =>
    // eslint-disable-next-line @tanstack/query/exhaustive-deps -- The budget is per view, not part of the shared cache key.
    queryOptions({
      queryKey: ['articles', 'notice-cache', pendingNotice],
      queryFn: pendingNotice
        ? () => {
            checks++;

            return fetchCache(pendingNotice);
          }
        : skipToken,
      initialData: pendingNotice ? initialCache : null,
      staleTime: 15_000,
      enabled: ({ state }) => !!pendingNotice && !state.data?.english && checks < 20,
      refetchInterval: 15_000,
      retry: false,
    });
}
