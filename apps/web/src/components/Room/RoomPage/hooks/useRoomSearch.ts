import { useMemo } from 'react';
import { useQuery } from '@tanstack/react-query';

import { roomQueries } from 'api/room/queries';
import filterRoomsByName from 'components/Room/utils/filterRoomsByName';
import useParamsHandler from 'utils/hooks/routing/useParamsHandler';

export default function useRoomSearch({ replacePage = false }: { replacePage?: boolean } = {}) {
  const { data } = useQuery(roomQueries.list());
  const { searchParams, setParams } = useParamsHandler();
  const keyword = searchParams.get('keyword') ?? '';
  const linkedRoomId = searchParams.get('roomId');
  const rooms = data?.lands;
  const results = useMemo(() => filterRoomsByName(rooms, keyword), [rooms, keyword]);

  const searchRooms = (value: string) => setParams({ keyword: value || undefined, roomId: undefined }, { replacePage });
  const clearLinkedRoom = () => {
    if (linkedRoomId !== null) void setParams({ roomId: undefined }, { replacePage: true });
  };

  return { rooms, results, keyword, searchRooms, linkedRoomId, clearLinkedRoom };
}
