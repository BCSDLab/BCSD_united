import { Suspense, useEffect } from 'react';
import { createFileRoute, useNavigate, useSearch, useParams } from '@tanstack/react-router';

import CallvanChatRoom from 'components/Callvan/components/CallvanChatRoom';
import { ChatInbox } from 'components/ChatInbox';
import Layout from 'components/layout';
import ROUTES from 'static/routes';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useMount from 'utils/hooks/state/useMount';
import useNetworkStatus from 'utils/hooks/state/useNetworkStatus';
import { parseQueryId } from 'utils/ts/parseServerSideParams';

function CallvanChatPage() {
  const routeNavigate = useNavigate();
  const routeQuery: Record<string, string | string[] | undefined> = {
    ...useSearch({ strict: false }),
    ...useParams({ strict: false }),
  };

  const isMobile = useMediaQuery();
  const mounted = useMount();

  useEffect(() => {
    if (mounted && !isMobile) {
      routeNavigate({ href: ROUTES.Main(), replace: true });
    }
  }, [mounted, isMobile, routeNavigate]);

  if (mounted && !isMobile) {
    return null;
  }

  const postId = Number(routeQuery.id);

  if (!postId) {
    return null;
  }

  return (
    <Suspense fallback={null}>
      <CallvanChatRoom key={postId} postId={postId} />
    </Suspense>
  );
}

export const Route = createFileRoute('/callvan/chat/$id/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  component: RouteComponent,
});

function RouteComponent() {
  const { id } = Route.useParams();
  const postId = parseQueryId(id);
  const isOnline = useNetworkStatus();
  if (!isOnline || postId === null) return <CallvanChatPage />;

  return (
    <Layout mobileHeader="page">
      <ChatInbox key={postId} matchRoom={(room) => room.domain_type === 'CALLVAN' && room.context_id === postId} />
    </Layout>
  );
}
