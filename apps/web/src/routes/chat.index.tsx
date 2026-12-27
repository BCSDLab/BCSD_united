import { useEffect } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';

import { chatQueries } from 'api/chat/queries';
import DefaultPhotoIcon from 'assets/svg/Articles/default-photo.svg';
import DefaultPhotoUrl from 'assets/svg/Articles/default-photo.svg?url';
import { useChatLogger } from 'components/Articles/hooks/useChatLogger';
import LostItemChatView from 'components/Articles/LostItemChatPage';
import LoadingSpinner from 'components/feedback/LoadingSpinner';
import Layout from 'components/layout';
import { ChatRoomList } from 'components/ui/Chat';
import ROUTES from 'static/routes';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useIsLoggedIn from 'utils/hooks/state/useIsLoggedIn';
import useNetworkStatus from 'utils/hooks/state/useNetworkStatus';
import { useUser } from 'utils/hooks/state/useUser';
import { formatChatRoomListTime } from 'utils/ts/chatTime';

import styles from 'pages/lost-item/chat/LostItemChatPage.module.scss';

const ROOM_LIST_POLLING_INTERVAL_MS = 10_000;

function ChatInbox() {
  const { roomId } = Route.useSearch();
  const navigate = useNavigate();
  const isMobile = useMediaQuery();
  const isOnline = useNetworkStatus();
  const { data: user } = useUser();
  const userId = user?.id ?? null;
  const { logMessageListSelcetClick } = useChatLogger();
  const { data: rooms = [], isPending } = useQuery({
    ...chatQueries.rooms(userId),
    enabled: userId !== null && isOnline,
    refetchInterval: isOnline ? ROOM_LIST_POLLING_INTERVAL_MS : false,
    throwOnError: (_error, query) => query.state.data === undefined,
  });

  const visibleRooms = rooms.filter((room) => room.domain_type === 'LOST_ITEM');
  const firstRoomId = visibleRooms[0]?.room_id;
  const selectedRoom = visibleRooms.find((room) => room.room_id === roomId);
  const isLoadingRooms = userId !== null && isOnline && isPending;

  useEffect(() => {
    if (!isMobile && roomId === undefined && firstRoomId) {
      void navigate({ href: ROUTES.Chat({ roomId: firstRoomId }), replace: true });
    }
  }, [isMobile, roomId, firstRoomId, navigate]);

  const items = visibleRooms.map((room) => ({
    key: room.room_id,
    href: ROUTES.Chat({ roomId: room.room_id }),
    title: room.room_name,
    timeLabel: room.last_message_at ? formatChatRoomListTime(room.last_message_at) : undefined,
    preview: room.last_message_is_image ? '사진을 보냈습니다.' : (room.last_message_content ?? ''),
    unreadCount: room.unread_message_count,
    avatar: room.image_url ? (
      <img
        src={room.image_url}
        alt="분실물 이미지"
        className={styles['chat-list--item-image']}
        onError={(event) => {
          event.currentTarget.src = DefaultPhotoUrl;
        }}
      />
    ) : (
      <DefaultPhotoIcon />
    ),
    isActive: room.room_id === selectedRoom?.room_id,
    onClick: logMessageListSelcetClick,
  }));

  return (
    <LostItemChatView
      userId={userId}
      roomId={selectedRoom?.room_id ?? ''}
      articleId={selectedRoom?.context_id ?? null}
      chatroomId={selectedRoom?.chat_room_id ?? null}
      isOnline={isOnline}
      isMobile={isMobile}
      isLoadingRooms={isLoadingRooms}
      requestedDetail={!isMobile || !!roomId}
      sidebar={isLoadingRooms ? <LoadingSpinner size="50px" /> : <ChatRoomList items={items} />}
      listHref={ROUTES.Chat()}
    />
  );
}

export const Route = createFileRoute('/chat/')({
  validateSearch: (search: Record<string, unknown>) => ({
    roomId: typeof search.roomId === 'string' ? search.roomId : undefined,
  }),
  staticData: { requireAuth: true },
  component: RouteComponent,
});

function RouteComponent() {
  const isLoggedIn = useIsLoggedIn();

  return <Layout mobileHeader="page">{isLoggedIn && <ChatInbox />}</Layout>;
}
