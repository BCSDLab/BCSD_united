import { env, waitUntil } from 'cloudflare:workers';

import { fetchApiRequest, forwardedApiHeaders, getApiBaseUrl } from 'utils/ssr/apiTarget';
import { handleUnibus } from 'utils/ssr/unibus';

/** `/api/unibus/*`는 KOIN API로 넘기지 않고 웹 Worker가 답한다. 사용자 확인만 KOIN API에 맡긴다. */
export function unibusHandlers(resource: 'session' | 'qrcode') {
  const handle = ({ request }: { request: Request }): Promise<Response> => {
    return handleUnibus(request, resource, {
      db: env.DB,
      // 비밀 값을 아직 등록하지 않은 환경에서는 undefined다. 이때 handleUnibus가 503으로 답한다.
      secret: env.UNIBUS_SESSION_SECRET,
      koinApi: (path) =>
        fetchApiRequest(
          new Request(getApiBaseUrl().replace(/\/$/, '') + path, {
            headers: forwardedApiHeaders(request),
            redirect: 'manual',
          }),
        ),
      later: (work) => waitUntil(work),
      clientIp: request.headers.get('cf-connecting-ip'),
    });
  };

  return { GET: handle, PUT: handle, DELETE: handle, POST: handle, PATCH: handle };
}
