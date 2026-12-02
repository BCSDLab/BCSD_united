import { useQuery } from '@tanstack/react-query';
import { notFound } from '@tanstack/react-router';

import { roomQueries } from 'api/room/queries';
import { isNotFoundKoinError } from 'utils/ts/httpError';

const useRoomDetail = (id: string) => {
  const { data: roomDetail, error } = useQuery(roomQueries.detail(id));

  if (error) {
    if (isNotFoundKoinError(error)) throw notFound();
    if (!roomDetail) throw error;
  }

  return { roomDetail };
};

export default useRoomDetail;
