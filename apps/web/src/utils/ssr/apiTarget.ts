import { env } from 'cloudflare:workers';

interface ApiEnvironment {
  KOIN_ENVIRONMENT?: string;
  KOIN_API_ORIGIN?: string;
  KOIN_API?: Fetcher;
  KOIN_PUBLIC_API?: Fetcher;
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

// 직접 연결은 nginx에서 이미 전환한 읽기 전용 경로의 부분집합이다. 상세의 조회수·검색어 기록은 제외한다.
const PUBLIC_LIST = /^\?boardId=(?:[4-9]|12|13)&page=(?:[1-9]\d?|100)&limit=(?:[1-9]|[1-4]\d|50)$/;
const PUBLIC_HEADER_TIMEOUT_MS = 5_000;
// 허용 헤더와 Accept는 apps/api/src/koin-db/public-reads.ts의 ordinaryHeader·anonymousJsonRead와 함께 변경한다.
const PUBLIC_HEADERS =
  /^(?:accept(?:-encoding|-language)?|connection|host|origin|referer|user-agent|priority|sec-(?:fetch|ch-ua)(?:-[\w-]+)?|cf-(?:connecting-ip|ipcountry|ray|visitor)|cdn-loop|x-(?:real-ip|forwarded-(?:for|proto|host|port)))$/i;

function eligiblePublicPath(url: URL) {
  const { pathname, search, searchParams } = url;
  if (search.length > 256) return false;
  switch (pathname) {
    case '/depts':
    case '/weather':
    case '/shops/categories':
    case '/banner-categories':
    case '/semesters':
    case '/v3/semesters':
    case '/bus/courses':
      return !search;
    case '/articles':
      return PUBLIC_LIST.test(search);
    case '/dinings':
      return !search || /^\?date=\d{6}$/.test(search);
    case '/bus/timetable/city':
      return (
        searchParams.size === 2 &&
        /^(400|402|405)$/.test(searchParams.get('bus_number') ?? '') &&
        /^(종합터미널|병천3리|황사동|유관순열사사적지)$/.test(searchParams.get('direction') ?? '')
      );
    case '/bus':
      return (
        searchParams.size === 3 &&
        searchParams.get('bus_type')?.toLowerCase() === 'city' &&
        /^(koreatech|station|terminal)$/i.test(searchParams.get('depart') ?? '') &&
        /^(koreatech|station|terminal)$/i.test(searchParams.get('arrival') ?? '')
      );
    default:
      return false;
  }
}

function anonymousJson(request: Request) {
  for (const name of request.headers.keys()) if (!PUBLIC_HEADERS.test(name)) return false;
  const accept = request.headers.get('accept');

  return !accept || /^(?:application\/json|\*\/\*|application\/json,\s*text\/plain,\s*\*\/\*)$/i.test(accept);
}

async function fetchPublic(service: Fetcher, request: Request) {
  request.signal.throwIfAborted();
  // nginx와 같은 5초 내에 응답 헤더가 와야 한다. 대체 요청과 이미 받은 본문에는 이 제한을 적용하지 않는다.
  const deadline = new AbortController();
  const signal = AbortSignal.any([request.signal, deadline.signal]);
  const timer = setTimeout(() => deadline.abort(), PUBLIC_HEADER_TIMEOUT_MS);
  let result: Response;
  try {
    result = await service.fetch(request, { signal });
  } catch (error) {
    if (request.signal.aborted) throw error;

    return fetch(request, { signal: request.signal });
  } finally {
    clearTimeout(timer);
  }
  if (result.status >= 500) {
    // 오류 본문은 이미 끊겼거나 취소가 지연될 수 있다. 정리 결과와 HTTP 대체 요청을 분리한다.
    void result.body?.cancel().catch(() => console.warn('Public API error body cancellation failed'));
    request.signal.throwIfAborted();

    return fetch(request, { signal: request.signal });
  }
  const response = new Response(result.body, result);
  response.headers.set('X-Koin-Transport', 'service');

  return response;
}

export function fetchApiRequest(request: Request, incoming?: Request): Promise<Response> {
  const bindings = getApiEnvironment();
  const url = new URL(request.url);
  if (url.origin !== bindings.KOIN_API_ORIGIN) {
    throw new Error('API request does not match the Worker environment.');
  }

  // 로컬 전체 API 검증 바인딩은 운영용 읽기 바인딩보다 우선한다.
  if (bindings.KOIN_API) return bindings.KOIN_API.fetch(request);
  if (
    bindings.KOIN_ENVIRONMENT === 'main' &&
    bindings.KOIN_PUBLIC_API &&
    request.method === 'GET' &&
    eligiblePublicPath(url) &&
    anonymousJson(request) &&
    (!incoming || anonymousJson(incoming))
  ) {
    return fetchPublic(bindings.KOIN_PUBLIC_API, request);
  }

  return fetch(request, { signal: request.signal });
}
