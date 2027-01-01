import { captureError } from '@koin/telemetry/runtime';
import { addIntegration, tanstackRouterBrowserTracingIntegration } from '@sentry/react';
import { createRouter, type Router } from '@tanstack/react-router';

import PageLoadError from 'components/boundary/PageLoadError';
import { routeTree } from 'routeTree.gen';
import { parseSearch, stringifySearch } from 'utils/routing/search';

export function getRouter() {
  const router = createRouter({
    routeTree,
    scrollRestoration: true,
    trailingSlash: 'never',
    parseSearch,
    stringifySearch,
    defaultPreload: false,
    defaultErrorComponent: PageLoadError,
    defaultOnCatch: (error) => captureError(error),
  });
  if (!router.isServer) addIntegration(tanstackRouterBrowserTracingIntegration(router));

  return router;
}
export type AppRouter = Router<typeof routeTree>;

declare module '@tanstack/react-router' {
  interface Register {
    router: AppRouter;
  }

  interface StaticDataRouteOption {
    requireAuth?: boolean;
    title?: string | ((pathname: string) => string);
    hasPageSeo?: boolean;
  }
}
