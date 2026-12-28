import { useEffect } from 'react';
import { createFileRoute, Navigate, useNavigate, useSearch, useParams } from '@tanstack/react-router';

import LostItemChatView from 'components/Articles/LostItemChatPage';
import { ChatInbox } from 'components/ChatInbox';
import Layout from 'components/layout';
import { ChatRoomList } from 'components/ui/Chat';
import ROUTES from 'static/routes';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useIsLoggedIn from 'utils/hooks/state/useIsLoggedIn';
import useNetworkStatus from 'utils/hooks/state/useNetworkStatus';
import { useUser } from 'utils/hooks/state/useUser';
import { parseQueryId } from 'utils/ts/parseServerSideParams';

interface LostItemChatPageProps {
  articleId: number | null;
  chatRoomId: number | null;
}

function LostItemChatPage({ articleId, chatRoomId }: LostItemChatPageProps) {
  const isMobile = useMediaQuery();
  const { data: userInfo } = useUser();

  // 오프라인에서는 게시글 ID와 방 ID가 모두 있어야 저장된 대화를 찾을 수 있다.
  const hasOfflineRoom = articleId !== null && chatRoomId !== null;

  return (
    <LostItemChatView
      userId={userInfo?.id ?? null}
      roomId=""
      articleId={hasOfflineRoom ? articleId : null}
      chatroomId={hasOfflineRoom ? chatRoomId : null}
      isOnline={false}
      isMobile={isMobile}
      isLoadingRooms={false}
      requestedDetail={!isMobile || hasOfflineRoom}
      sidebar={<ChatRoomList items={[]} />}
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
  const parsedArticleId = parseQueryId(articleId);
  const parsedChatRoomId = parseQueryId(chatRoomId);
  const isList = articleId === undefined && chatRoomId === undefined;
  const hasValidRoom = parsedChatRoomId !== null && (articleId === undefined || parsedArticleId !== null);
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
          room.chat_room_id === parsedChatRoomId &&
          (articleId === undefined || room.context_id === parsedArticleId)
        }
      />
    );
  }

  return <LostItemChatPage articleId={parsedArticleId} chatRoomId={parsedChatRoomId} />;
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
