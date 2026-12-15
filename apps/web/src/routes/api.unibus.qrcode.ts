import { createFileRoute } from '@tanstack/react-router';

import { unibusHandlers } from 'utils/ssr/unibusRoute';

export const Route = createFileRoute('/api/unibus/qrcode')({
  server: { handlers: unibusHandlers('qrcode') },
});
