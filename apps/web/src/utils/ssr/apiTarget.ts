import { env } from 'cloudflare:workers';

interface ApiEnvironment {
  KOIN_ENVIRONMENT?: string;
  KOIN_API_ORIGIN?: string;
  KOIN_API?: Fetcher;
}

// 웹은 KOIN_API_V2(Java) 운영·stage 서버를 사용한다
const MAIN_API_ORIGIN = 'https://api.koreatech.in';
const PREVIEW_API_ORIGIN = 'https://api.stage.koreatech.in';

function getApiEnvironment(): ApiEnvironment {
  const bindings: ApiEnvironment = env;
  let expectedOrigin: string | undefined;
  if (bindings.KOIN_ENVIRONMENT === 'main') expectedOrigin = MAIN_API_ORIGIN;
  if (bindings.KOIN_ENVIRONMENT === 'preview') expectedOrigin = PREVIEW_API_ORIGIN;

  if (!expectedOrigin || bindings.KOIN_API_ORIGIN !== expectedOrigin) {
    throw new Error('API origin does not match the Worker environment.');
  }

  return bindings;
}

export function getApiBaseUrl(): string {
  return getApiEnvironment().KOIN_API_ORIGIN!;
}

const FORWARDED_REQUEST_HEADERS = [
  'cookie',
  'content-type',
  'accept',
  'x-csrf-token',
  'access_history_id',
  'user-agent',
];

/** 브라우저 요청에서 KOIN API로 넘기는 헤더. 쿠키 인증은 API가 Origin·Referer로 출처를 다시 확인한다. */
export function forwardedApiHeaders(request: Request): Headers {
  const headers = new Headers();
  for (const name of FORWARDED_REQUEST_HEADERS) {
    const value = request.headers.get(name);
    if (value) headers.set(name, value);
  }
  const origin = request.headers.get('origin');
  const referer = request.headers.get('referer');
  if (origin) headers.set('Origin', origin);
  if (referer) headers.set('Referer', referer);
  if (!origin && !referer && request.headers.get('sec-fetch-site') === 'same-origin') {
    headers.set('Origin', new URL(request.url).origin);
  }
  // API는 사용자 IP를 `X-Forwarded-For`에서 읽는다. 브라우저가 보낸 값은 위조할 수 있으므로 Cloudflare가 확인한 IP만 넘긴다
  const clientIp = request.headers.get('cf-connecting-ip');
  if (clientIp) headers.set('X-Forwarded-For', clientIp);

  return headers;
}

export function fetchApiRequest(request: Request): Promise<Response> {
  const bindings = getApiEnvironment();
  if (new URL(request.url).origin !== bindings.KOIN_API_ORIGIN) {
    throw new Error('API request does not match the Worker environment.');
  }

  // `KOIN_API`는 오프라인 검증 빌드에서만 붙는 로컬 API Worker다. 배포된 웹은 HTTP로 호출한다
  return bindings.KOIN_API ? bindings.KOIN_API.fetch(request) : fetch(request);
}
