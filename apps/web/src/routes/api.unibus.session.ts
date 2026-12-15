import { createFileRoute } from '@tanstack/react-router';

import { unibusHandlers } from 'utils/ssr/unibusRoute';

export const Route = createFileRoute('/api/unibus/session')({
  server: { handlers: unibusHandlers('session') },
});
