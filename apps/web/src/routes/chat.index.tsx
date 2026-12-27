import { Suspense, useEffect, useRef } from 'react';
import { cn } from '@bcsdlab/utils';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate } from '@tanstack/react-router';

import type { ChatRoomResponse } from 'api/chat/entity';
import { chatQueries } from 'api/chat/queries';
import DefaultPhotoIcon from 'assets/svg/Articles/default-photo.svg';
import DefaultPhotoUrl from 'assets/svg/Articles/default-photo.svg?url';
import CarIcon from 'assets/svg/Callvan/car.svg';
import PeopleIcon from 'assets/svg/Callvan/people.svg';
import TeamDefaultPhotoIcon from 'assets/svg/Team/default-photo.svg';
import { useChatLogger } from 'components/Articles/hooks/useChatLogger';
import LostItemChatView from 'components/Articles/LostItemChatPage';
import ErrorBoundary from 'components/boundary/ErrorBoundary';
import { CallvanChatMessages } from 'components/Callvan/components/CallvanChatRoom';
import LoadingSpinner from 'components/feedback/LoadingSpinner';
import Layout from 'components/layout';
import MobilePageHeader from 'components/layout/MobilePageHeader';
import { TeamChatRoomDetail } from 'components/Team/components/TeamChatRoom';
import { ChatLayout, ChatRoomList } from 'components/ui/Chat';
import ROUTES from 'static/routes';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useIsLoggedIn from 'utils/hooks/state/useIsLoggedIn';
import useNetworkStatus from 'utils/hooks/state/useNetworkStatus';
import { useUser } from 'utils/hooks/state/useUser';
import { formatChatRoomListTime } from 'utils/ts/chatTime';
import { hasInAppHistory } from 'utils/ts/inAppNavigation';
import showToast from 'utils/ts/showToast';

import teamStyles from 'components/Team/components/TeamChatRoom/TeamChatRoom.module.scss';
import styles from 'pages/lost-item/chat/LostItemChatPage.module.scss';

const ROOM_LIST_POLLING_INTERVAL_MS = 10_000;

function getRoomAvatar(room: ChatRoomResponse) {
  if (room.domain_type === 'CALLVAN') return <CarIcon />;
  if (room.domain_type === 'TEAM_RECRUITMENT') return <TeamDefaultPhotoIcon />;
  if (!room.image_url) return <DefaultPhotoIcon />;

  return (
    <img
      src={room.image_url}
      alt="분실물 이미지"
      className={styles['chat-list--item-image']}
      onError={(event) => {
        event.currentTarget.src = DefaultPhotoUrl;
      }}
    />
  );
}

function CallvanInboxHeader({ room, onBack }: { room: ChatRoomResponse; onBack?: () => void }) {
  const memberCount = room.member_count !== null && room.max_member_count !== null && (
    <span className={teamStyles['chat-room__memberCount']}>
      <PeopleIcon />
      {room.member_count}/{room.max_member_count}
    </span>
  );

  return (
    <>
      <MobilePageHeader title={room.room_name} onBack={onBack} rightAction={memberCount} />
      <div className={teamStyles['chat-room__desktopHeader']}>
        <h2>{room.room_name}</h2>
        {memberCount}
      </div>
    </>
  );
}

interface ChatInboxProps {
  roomId?: string;
  matchRoom?: (room: ChatRoomResponse) => boolean;
}

export function ChatInbox({ roomId, matchRoom }: ChatInboxProps) {
  const hasCheckedLink = useRef(false);
  const navigate = useNavigate();
  const isMobile = useMediaQuery();
  const isOnline = useNetworkStatus();
  const { data: user } = useUser();
  const userId = user?.id ?? null;
  const { logMessageListSelcetClick } = useChatLogger();
  const {
    data: rooms = [],
    isPending,
    isFetchedAfterMount,
    isError,
  } = useQuery({
    ...chatQueries.rooms(userId),
    enabled: userId !== null && isOnline,
    refetchInterval: isOnline ? ROOM_LIST_POLLING_INTERVAL_MS : false,
    throwOnError: (_error, query) => query.state.data === undefined,
  });

  const firstRoomId = rooms[0]?.room_id;
  const selectedRoom = rooms.find((room) => room.room_id === roomId);
  const isLoadingRooms = userId !== null && isOnline && (isPending || (!!matchRoom && !isFetchedAfterMount));

  useEffect(() => {
    if (matchRoom) {
      // 기존 링크는 최신 목록에서 방이 하나로 특정될 때만 연다.
      if (!isFetchedAfterMount || isError || hasCheckedLink.current) return;
      hasCheckedLink.current = true;
      const matches = rooms.filter(matchRoom);
      if (matches.length === 1) {
        void navigate({ href: ROUTES.Chat({ roomId: matches[0].room_id }), replace: true });
      } else {
        showToast('error', '채팅방을 찾을 수 없습니다.');
      }

      return;
    }

    if (!isMobile && roomId === undefined && firstRoomId) {
      void navigate({ href: ROUTES.Chat({ roomId: firstRoomId }), replace: true });
    }
  }, [isMobile, roomId, firstRoomId, navigate, matchRoom, rooms, isFetchedAfterMount, isError]);

  const items = rooms.map((room) => ({
    key: room.room_id,
    href: ROUTES.Chat({ roomId: room.room_id }),
    title: room.room_name,
    timeLabel: room.last_message_at ? formatChatRoomListTime(room.last_message_at) : undefined,
    preview: room.last_message_is_image ? '사진을 보냈습니다.' : (room.last_message_content ?? ''),
    unreadCount: room.unread_message_count,
    avatar: getRoomAvatar(room),
    avatarAriaHidden: room.domain_type !== 'LOST_ITEM',
    isActive: room.room_id === selectedRoom?.room_id,
    onClick: room.domain_type === 'LOST_ITEM' ? logMessageListSelcetClick : undefined,
  }));

  const sidebar = isLoadingRooms ? <LoadingSpinner size="50px" /> : <ChatRoomList items={items} />;

  if (
    userId !== null &&
    (selectedRoom?.domain_type === 'TEAM_RECRUITMENT' || selectedRoom?.domain_type === 'CALLVAN')
  ) {
    const onBack = hasInAppHistory() ? undefined : () => void navigate({ href: ROUTES.Chat(), replace: true });

    return (
      <div className={styles.container}>
        {!isMobile && <h1 className={styles.title}>쪽지</h1>}
        <ChatLayout
          className={cn({ [styles['chat-container']]: true, [teamStyles.chat]: !isMobile })}
          sidebarClassName={styles['chat-list']}
          panelClassName={teamStyles['chat-room']}
          sidebar={!isMobile && sidebar}
        >
          <ErrorBoundary key={selectedRoom.room_id} fallbackClassName={styles.chat__empty}>
            <Suspense
              fallback={
                <div className={styles.chat__empty} role="status" aria-label="채팅방을 불러오는 중입니다.">
                  <LoadingSpinner size="50px" />
                </div>
              }
            >
              {selectedRoom.domain_type === 'CALLVAN' ? (
                <>
                  <CallvanInboxHeader room={selectedRoom} onBack={onBack} />
                  <CallvanChatMessages
                    room={selectedRoom}
                    userId={userId}
                    disabled={!isOnline || !selectedRoom.can_send}
                  />
                </>
              ) : (
                <TeamChatRoomDetail selectedRoom={selectedRoom} userId={userId} onBack={onBack} />
              )}
            </Suspense>
          </ErrorBoundary>
        </ChatLayout>
      </div>
    );
  }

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
      sidebar={sidebar}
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
  const { roomId } = Route.useSearch();

  return <Layout mobileHeader="page">{isLoggedIn && <ChatInbox roomId={roomId} />}</Layout>;
}
