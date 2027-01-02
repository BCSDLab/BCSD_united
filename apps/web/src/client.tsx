import 'utils/ts/objectHasOwn';
import 'sentryClient';

import { startTransition, type ErrorInfo } from 'react';
import { captureException } from '@sentry/core';
import { StartClient } from '@tanstack/react-start/client';
import { hydrateRoot } from 'react-dom/client';

function reportRecoverableError(error: unknown, info: ErrorInfo) {
  if (process.env.NEXT_PUBLIC_KOIN_ENVIRONMENT === 'preview' && info.componentStack) {
    // 렌더링한 값이나 URL 대신 컴포넌트 이름만 남긴다.
    const components = Array.from(
      info.componentStack.matchAll(/^\s+at ([A-Z][\w$]{0,79})(?= \(|$)/gm),
      ([, name]) => name,
    );
    if (components.length) {
      captureException(error, { extra: { reactComponents: components.slice(0, 32) } });

      return;
    }
  }
  captureException(error);
}

if (typeof document !== 'undefined') {
  startTransition(() => {
    hydrateRoot(document, <StartClient />, {
      onRecoverableError: reportRecoverableError,
      onUncaughtError: (error) => captureException(error),
    });
  });
}
