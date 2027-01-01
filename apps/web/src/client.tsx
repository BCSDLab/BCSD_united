import 'utils/ts/objectHasOwn';
import 'sentryClient';

import { startTransition } from 'react';
import { captureException } from '@sentry/core';
import { StartClient } from '@tanstack/react-start/client';
import { hydrateRoot } from 'react-dom/client';

if (typeof document !== 'undefined') {
  startTransition(() => {
    hydrateRoot(document, <StartClient />, {
      onRecoverableError: (error) => captureException(error),
      onUncaughtError: (error) => captureException(error),
    });
  });
}
