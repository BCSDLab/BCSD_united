import { useEffect } from 'react';
import { createFileRoute, Navigate, useNavigate, useSearch, useParams } from '@tanstack/react-router';

import DefaultPhotoIcon from 'assets/svg/Articles/default-photo.svg';
import DefaultPhotoUrl from 'assets/svg/Articles/default-photo.svg?url';
import { useChatLogger } from 'components/Articles/hooks/useChatLogger';
import LostItemChatView from 'components/Articles/LostItemChatPage';
import useLostItemChatRooms from 'components/Articles/LostItemChatPage/hooks/useLostItemChatRooms';
import { ChatInbox } from 'components/ChatInbox';
import Layout from 'components/layout';
import { ChatRoomList } from 'components/ui/Chat';
import ROUTES from 'static/routes';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useIsLoggedIn from 'utils/hooks/state/useIsLoggedIn';
import useNetworkStatus from 'utils/hooks/state/useNetworkStatus';
import { useUser } from 'utils/hooks/state/useUser';
import { formatChatRoomListTime } from 'utils/ts/chatTime';
import { parseQueryId } from 'utils/ts/parseServerSideParams';

import styles from 'pages/lost-item/chat/LostItemChatPage.module.scss';

interface LostItemChatPageProps {
  articleIdParam: string | null;
  chatRoomIdParam: string | null;
}

function LostItemChatPage({ articleIdParam, chatRoomIdParam }: LostItemChatPageProps) {
  const isMobile = useMediaQuery();
  const isOnline = useNetworkStatus();
  const { data: userInfo } = useUser();
  const userId = userInfo?.id ?? null;

  const { logMessageListSelcetClick } = useChatLogger();

  const requestedDetail = !isMobile || !!chatRoomIdParam;

  const { chatroomList, roomId, articleId, chatroomId, isLoadingRooms } = useLostItemChatRooms({
    userId,
    articleId: articleIdParam,
    chatroomId: chatRoomIdParam,
    isOnline,
    autoSelectFirst: requestedDetail,
  });

  const addErrorImage = (e: React.SyntheticEvent<HTMLImageElement, Event>) => {
    e.currentTarget.src = DefaultPhotoUrl;
  };

  const chatRoomItems = (chatroomList ?? []).map(
    ({
      article_id,
      chat_room_id,
      article_title,
      last_message_at,
      lost_item_image_url,
      recent_message_content,
      unread_message_count,
    }) => ({
      key: `${chat_room_id}-${article_id}`,
      href: ROUTES.LostItemChat({ articleId: String(article_id), chatRoomId: String(chat_room_id) }),
      title: article_title,
      timeLabel: formatChatRoomListTime(last_message_at),
      preview: recent_message_content,
      unreadCount: unread_message_count,
      avatar: lost_item_image_url ? (
        <img
          src={lost_item_image_url}
          alt="분실물 이미지"
          className={styles['chat-list--item-image']}
          onError={addErrorImage}
        />
      ) : (
        <DefaultPhotoIcon />
      ),
      isActive: article_id === Number(articleId) && chat_room_id === Number(chatroomId),
      onClick: logMessageListSelcetClick,
    }),
  );

  return (
    <LostItemChatView
      userId={userId}
      roomId={roomId}
      articleId={articleId}
      chatroomId={chatroomId}
      isOnline={isOnline}
      isMobile={isMobile}
      isLoadingRooms={isLoadingRooms}
      requestedDetail={requestedDetail}
      sidebar={<ChatRoomList items={chatRoomItems} />}
    />
  );
}

function LostItemChatPageWrapper() {
  const isLoggedIn = useIsLoggedIn();
  const isOnline = useNetworkStatus();
  const routeNavigate = useNavigate();
  const routeQuery: Record<string, string | string[] | undefined> = {
    ...useSearch({ strict: false }),
    ...useParams({ strict: false }),
  };

  const articleId = routeQuery.articleId;
  const chatRoomId = routeQuery.chatRoomId ?? routeQuery.chatroomId;
  const isList = articleId === undefined && chatRoomId === undefined;
  const hasValidRoom =
    parseQueryId(chatRoomId) !== null && (articleId === undefined || parseQueryId(articleId) !== null);
  const hasInvalidParams = !isList && !hasValidRoom;

  useEffect(() => {
    if (hasInvalidParams) {
      void routeNavigate({ href: ROUTES.LostItemChat(), replace: true });
    }
  }, [routeNavigate, hasInvalidParams]);

  if (!isLoggedIn || hasInvalidParams) return null;

  if (isOnline) {
    if (isList) return <Navigate to={ROUTES.Chat()} replace />;

    return (
      <ChatInbox
        key={`${articleId}-${chatRoomId}`}
        matchRoom={(room) =>
          room.domain_type === 'LOST_ITEM' &&
          room.chat_room_id === Number(chatRoomId) &&
          (articleId === undefined || room.context_id === Number(articleId))
        }
      />
    );
  }

  return (
    <LostItemChatPage
      articleIdParam={typeof articleId === 'string' ? articleId : null}
      chatRoomIdParam={typeof chatRoomId === 'string' ? chatRoomId : null}
    />
  );
}

export const Route = createFileRoute('/lost-item/chat/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  staticData: { requireAuth: true },
  component: RouteComponent,
});

function RouteComponent() {
  const page = <LostItemChatPageWrapper />;

  return <Layout mobileHeader="page">{page}</Layout>;
}
