import { createFileRoute } from '@tanstack/react-router';

import { ChatInbox } from 'components/ChatInbox';
import Layout from 'components/layout';
import useIsLoggedIn from 'utils/hooks/state/useIsLoggedIn';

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
