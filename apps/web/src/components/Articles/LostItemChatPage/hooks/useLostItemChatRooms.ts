import { useQuery } from '@tanstack/react-query';

import { chatQueries } from 'api/chat/queries';
import { parseQueryId } from 'utils/ts/parseServerSideParams';

const ROOM_LIST_POLLING_INTERVAL_MS = 10_000;

interface UseLostItemChatRoomsOptions {
  userId: number | null;
  articleId: number | string | null;
  chatroomId: number | string | null;
  isOnline?: boolean;
  autoSelectFirst?: boolean;
}

export default function useLostItemChatRooms({
  userId,
  articleId,
  chatroomId,
  isOnline = true,
  autoSelectFirst = true,
}: UseLostItemChatRoomsOptions) {
  const { data: rooms, isPending: isRoomsPending } = useQuery({
    ...chatQueries.rooms(userId, 'LOST_ITEM'),
    enabled: userId !== null && isOnline,
    staleTime: isOnline ? 0 : Infinity,
    refetchInterval: isOnline ? ROOM_LIST_POLLING_INTERVAL_MS : false,
    refetchIntervalInBackground: false,
  });

  const findMatchedRoom = () => {
    if (chatroomId != null) {
      const matches = rooms?.filter(
        (room) =>
          room.chat_room_id === Number(chatroomId) && (articleId == null || room.context_id === Number(articleId)),
      );

      // 방 번호는 게시글마다 중복될 수 있다. 게시글 ID가 없는 링크는 일치하는 방이 하나일 때만 연다.
      return matches?.length === 1 ? matches[0] : undefined;
    }
    if (articleId == null && autoSelectFirst) return rooms?.[0];

    return undefined;
  };

  const matchedRoom = findMatchedRoom();
  const roomId = matchedRoom?.room_id ?? '';

  const offlineArticleId = !isOnline && articleId != null ? parseQueryId(String(articleId)) : null;
  const offlineChatroomId = !isOnline && chatroomId != null ? parseQueryId(String(chatroomId)) : null;
  const hasOfflineRoom = offlineArticleId !== null && offlineChatroomId !== null;

  // 오프라인에서는 두 ID가 모두 있는 URL로 저장된 대화를 찾고, 서버 room_id는 만들지 않는다.
  const defaultChatroomId = matchedRoom?.chat_room_id ?? (hasOfflineRoom ? offlineChatroomId : null);
  const defaultArticleId = matchedRoom?.context_id ?? (hasOfflineRoom ? offlineArticleId : null);

  // 조회 전환을 독립적으로 적용하기 위해 화면이 사용하던 필드 이름을 여기서 유지한다.
  const chatroomList = rooms?.map((room) => ({
    article_id: room.context_id,
    chat_room_id: room.chat_room_id,
    article_title: room.room_name,
    lost_item_image_url: room.image_url ?? '',
    recent_message_content: room.last_message_is_image ? '사진을 보냈습니다.' : (room.last_message_content ?? ''),
    unread_message_count: room.unread_message_count,
    last_message_at: room.last_message_at ?? '',
  }));

  return {
    chatroomList,
    roomId,
    articleId: defaultArticleId,
    chatroomId: defaultChatroomId,
    isLoadingRooms: userId !== null && isOnline && isRoomsPending,
  };
}
