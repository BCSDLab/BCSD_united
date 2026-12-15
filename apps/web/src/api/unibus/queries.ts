import { mutationOptions, queryOptions, type QueryClient } from '@tanstack/react-query';

import { isKoinError } from 'interfaces/APIError';

import type { UnibusLinkRequest } from './entity';
import { deleteUnibusSession, getUnibusQr, putUnibusSession } from './index';

export const unibusQueryKeys = {
  qr: ['unibus', 'qr'] as const,
};

/** 통학버스 예약 계정을 아직 연결하지 않았거나 연결이 만료된 경우. */
export const isUnibusNotLinked = (error: unknown) => isKoinError(error) && error.code === 'UNIBUS_NOT_LINKED';

export const unibusQueries = {
  // 탑승 QR은 만료가 짧고 사용자별이라 캐시에 남기지 않고 화면에 들어올 때마다 새로 받는다.
  qr: () =>
    queryOptions({
      queryKey: unibusQueryKeys.qr,
      queryFn: () => getUnibusQr(),
      staleTime: 0,
      gcTime: 0,
      retry: false,
    }),
};

export const unibusMutations = {
  link: (queryClient: QueryClient) =>
    mutationOptions({
      mutationFn: (data: UnibusLinkRequest) => putUnibusSession(data),
      onSuccess: () => queryClient.resetQueries({ queryKey: unibusQueryKeys.qr }),
    }),

  unlink: (queryClient: QueryClient) =>
    mutationOptions({
      mutationFn: () => deleteUnibusSession(),
      onSuccess: () => queryClient.resetQueries({ queryKey: unibusQueryKeys.qr }),
    }),
};
