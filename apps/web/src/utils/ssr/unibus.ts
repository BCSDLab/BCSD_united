import { z } from 'zod';

/**
 * 통학버스 예약 서비스(유니버스)의 탑승 QR을 KOIN에서 보여 주기 위한 연결. 웹 Worker가 `/api/unibus/*`로 직접 답한다.
 * - 유니버스 세션 쿠키는 SameSite 미지정(Lax)이라 다른 사이트의 요청에는 실리지 않는다. 그래서 서버가 대신 호출한다.
 * - 비밀번호는 연결 요청에 한 번 전달만 하고 저장하지 않는다. 유니버스가 준 세션 값만 암호화해 D1에 둔다.
 * - 아이디·비밀번호·세션 값·QR 내용은 로그와 오류 응답에 싣지 않는다.
 */
const UPSTREAM = 'https://koreatech.unibus.kr/api/v1/index.php';
const UPSTREAM_COOKIE = 'UNIBUS-KOREATECH-MOBILE';
const TIMEOUT_MS = 8000;
// 유니버스는 User-Agent가 없는 요청을 403으로 막는다. Workers의 fetch는 User-Agent를 붙이지 않는다.
const USER_AGENT = 'Mozilla/5.0 (compatible; KOIN; +https://koreatech.in)';
// 유니버스는 X-Forwarded-For의 첫 주소를 IPv4 길이 칸에 기록해서, IPv6면 요청이 PHP 오류로 실패한다.
// Workers는 IPv6로 나가므로 사용자의 IPv4를 앞에 붙이고, 사용자가 IPv6면 이 자리 표시 주소를 쓴다.
const IPV4 = /^(?:(?:25[0-5]|2[0-4]\d|1?\d?\d)\.){3}(?:25[0-5]|2[0-4]\d|1?\d?\d)$/;
const UNKNOWN_IPV4 = '0.0.0.0';
// 유니버스 세션은 약 120일 유지된다. 응답에 만료가 없거나 더 길면 이 값으로 자른다.
const MAX_AGE_MS = 120 * 24 * 60 * 60 * 1000;
// 쿠키 값으로 그대로 실을 수 있는 문자만 받는다(구분자·공백·제어 문자 제외).
const SESSION_VALUE = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]{1,4096}$/;
const MIN_SECRET_LENGTH = 32;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const credentials = z.object({ id: z.string().trim().min(1).max(100), password: z.string().min(1).max(100) });
const qrPayload = z.object({ content: z.string().min(1), expire: z.number().int().positive() });
const koinUser = z.object({ id: z.number().int() });
const koinSession = z.object({ authenticated: z.boolean(), csrf_token: z.string().nullable().optional() });

export interface UnibusDependencies {
  /** 연결을 저장하는 D1(koin-api와 같은 DB). `unibus_session` 테이블이 있어야 한다. */
  db: D1Database;
  /** 세션 암호화 키의 재료. */
  secret: string | undefined;
  /** KOIN API를 사용자의 쿠키로 호출한다. `path`는 `/v3/users/me` 같은 API 경로다. */
  koinApi: (path: string) => Promise<Response>;
  /** 응답 뒤에 끝내도 되는 작업. */
  later: (work: Promise<unknown>) => void;
  /** Cloudflare가 확인한 사용자 IP(`cf-connecting-ip`). */
  clientIp: string | null;
  now?: number;
}

class UnibusError extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    message: string,
  ) {
    super(message);
  }
}

const NO_STORE = { 'Cache-Control': 'no-store' };
const failure = (status: number, code: string, message: string) =>
  Response.json({ code, message }, { status, headers: NO_STORE });
const unavailable = () => new UnibusError(502, 'UNIBUS_UNAVAILABLE', '통학버스 예약 서비스에 연결하지 못했습니다.');
const notLinked = () => new UnibusError(404, 'UNIBUS_NOT_LINKED', '통학버스 예약 계정을 연결해 주세요.');
const unauthorized = () => new UnibusError(401, 'UNAUTHORIZED_USER', '인증이 필요합니다.');
const koinUnavailable = () => new UnibusError(502, 'KOIN_UPSTREAM_UNAVAILABLE', 'API 연결에 실패했습니다.');

function upstream(deps: UnibusDependencies, ctrl: string, action: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  headers.set('User-Agent', USER_AGENT);
  headers.set('X-Forwarded-For', deps.clientIp && IPV4.test(deps.clientIp) ? deps.clientIp : UNKNOWN_IPV4);

  return fetch(`${UPSTREAM}?ctrl=${ctrl}&action=${action}`, {
    ...init,
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(TIMEOUT_MS),
  }).catch(() => {
    throw unavailable();
  });
}

/** 유니버스 응답이 세션 쿠키를 (재)발급했으면 그 값과 만료 시각(ms)을 돌려준다. */
function issuedSession(response: Response, now: number): { value: string; expiresAt: number } | null {
  for (const cookie of response.headers.getSetCookie()) {
    const [pair = '', ...attributes] = cookie.split(';');
    const index = pair.indexOf('=');
    if (index < 0 || pair.slice(0, index).trim() !== UPSTREAM_COOKIE) continue;
    const value = pair.slice(index + 1).trim();
    if (!SESSION_VALUE.test(value)) return null;
    // 브라우저와 같게 Max-Age가 Expires보다 우선한다(RFC 6265). 둘 다 없으면 상한까지 유지한다.
    let maxAge: number | undefined;
    let expires: number | undefined;
    for (const attribute of attributes) {
      const [name = '', raw = ''] = attribute.split('=');
      const key = name.trim().toLowerCase();
      if (key === 'max-age' && /^-?\d+$/.test(raw.trim())) maxAge = Number(raw) * 1000;
      if (key === 'expires' && Number.isFinite(Date.parse(raw.trim()))) expires = Date.parse(raw.trim()) - now;
    }
    const lifetime = Math.min(maxAge ?? expires ?? MAX_AGE_MS, MAX_AGE_MS);

    return lifetime > 0 ? { value, expiresAt: now + lifetime } : null;
  }

  return null;
}

// 사용자 ID를 AAD로 묶어 다른 사용자의 행에 옮겨 붙인 값은 풀리지 않는다.
async function sessionKey(secret: string | undefined): Promise<CryptoKey> {
  if (!secret || secret.length < MIN_SECRET_LENGTH) {
    throw new UnibusError(503, 'UNIBUS_CONFIGURATION_ERROR', '통학버스 QR 설정이 올바르지 않습니다.');
  }
  const material = await crypto.subtle.importKey('raw', encoder.encode(secret), 'HKDF', false, ['deriveKey']);

  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: encoder.encode('koin:unibus-session:v1') },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function seal(secret: string | undefined, userId: number, value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(String(userId)) },
    await sessionKey(secret),
    encoder.encode(value),
  );
  const sealed = new Uint8Array(iv.length + cipher.byteLength);
  sealed.set(iv);
  sealed.set(new Uint8Array(cipher), iv.length);

  return btoa(String.fromCharCode(...sealed));
}

async function open(secret: string | undefined, userId: number, sealed: string): Promise<string | null> {
  const key = await sessionKey(secret);
  try {
    const bytes = Uint8Array.from(atob(sealed), (char) => char.charCodeAt(0));
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(String(userId)) },
      key,
      bytes.subarray(12),
    );

    return decoder.decode(plain);
  } catch {
    // 키가 바뀌었거나 값이 손상됐다. 연결이 없는 것으로 본다.
    return null;
  }
}

async function json(response: Response): Promise<unknown> {
  return response.json().catch(() => null);
}

/**
 * KOIN 사용자 ID. 세션 판정은 KOIN API에 맡긴다.
 * 로그인이 풀렸으면 KOIN API의 401을 그대로 돌려줘 웹의 토큰 갱신·재시도가 다른 API와 같게 동작한다.
 */
async function koinUserId(request: Request, deps: UnibusDependencies): Promise<number | Response> {
  const me = await deps.koinApi('/v3/users/me').catch(() => {
    throw koinUnavailable();
  });
  if (me.status === 401 || me.status === 403) {
    return new Response(me.body, {
      status: me.status,
      headers: { 'Content-Type': me.headers.get('Content-Type') ?? 'application/json', ...NO_STORE },
    });
  }
  const user = me.ok ? koinUser.safeParse(await json(me)) : null;
  if (!user?.success) throw koinUnavailable();
  if (request.method === 'GET') return user.data.id;

  // 쿠키 세션으로 상태를 바꾸는 요청은 세션의 CSRF 토큰이 헤더에 있어야 한다. KOIN API가 쓰기 요청에 하는 확인과 같다.
  const response = await deps.koinApi('/v2/web/auth/session').catch(() => {
    throw koinUnavailable();
  });
  const session = response.ok ? koinSession.safeParse(await json(response)) : null;
  if (!session?.success) throw koinUnavailable();
  const csrf = session.data.authenticated ? session.data.csrf_token : null;
  if (!csrf) throw unauthorized();
  if (request.headers.get('X-CSRF-Token') !== csrf) {
    throw new UnibusError(403, 'INVALID_CSRF_TOKEN', '올바르지 않은 CSRF 토큰입니다.');
  }

  return user.data.id;
}

/** 유니버스에 로그인해 세션을 저장한다. 계정이 틀리면 유니버스 안내 문구를 그대로 전한다. */
async function link(deps: UnibusDependencies, userId: number, body: unknown, now: number): Promise<Response> {
  const parsed = credentials.safeParse(body);
  if (!parsed.success) throw new UnibusError(400, 'INVALID_REQUEST_BODY', '잘못된 요청입니다.');
  await sessionKey(deps.secret);
  const response = await upstream(deps, 'Auth', 'login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id: parsed.data.id, pass: parsed.data.password }),
  });
  if (response.status === 400 || response.status === 401) {
    const reason = z.object({ msg: z.string().max(200) }).safeParse(await json(response));
    // 401은 KOIN 로그인 만료를 뜻하므로 쓰지 않는다.
    throw new UnibusError(
      400,
      'UNIBUS_LOGIN_FAILED',
      reason.success ? reason.data.msg : '아이디 또는 비밀번호를 확인해 주세요.',
    );
  }
  const session = response.ok ? issuedSession(response, now) : null;
  if (!session) {
    // 값은 싣지 않고 상태와 쿠키 이름만 남긴다.
    const cookies = response.headers.getSetCookie().map((cookie) => cookie.split('=')[0]);
    console.warn('unibus login: no session', response.status, cookies);
    throw unavailable();
  }
  await deps.db
    .prepare(
      'INSERT INTO unibus_session(user_id,session,expires_at,updated_at) VALUES(?,?,?,?) ON CONFLICT(user_id) DO UPDATE SET session=excluded.session, expires_at=excluded.expires_at, updated_at=excluded.updated_at',
    )
    .bind(userId, await seal(deps.secret, userId, session.value), session.expiresAt, now)
    .run();

  return new Response(null, { status: 204, headers: NO_STORE });
}

/** 탑승 QR. value는 유니버스 화면이 QR로 그리는 것과 같은 값(응답에서 표시용 필드를 뺀 JSON)이다. */
async function qrcode(deps: UnibusDependencies, userId: number, now: number): Promise<Response> {
  const row = await deps.db
    .prepare('SELECT session FROM unibus_session WHERE user_id=? AND expires_at>?')
    .bind(userId, now)
    .first<{ session: string }>();
  const value = row ? await open(deps.secret, userId, row.session) : null;
  if (!row || value === null) throw notLinked();
  const response = await upstream(deps, 'QrCode', 'qrcode', {
    headers: { Cookie: `${UPSTREAM_COOKIE}=${value}` },
  });
  // 유니버스를 기다리는 동안 사용자가 연결을 끊거나 다른 계정으로 다시 연결했을 수 있다.
  // 이 응답은 조회 당시의 행에만 적용한다: 끊은 연결을 되살리지 않고, 새 연결을 지우거나 덮어쓰지 않는다.
  if (response.status === 401 || response.status === 403) {
    await deps.db.prepare('DELETE FROM unibus_session WHERE user_id=? AND session=?').bind(userId, row.session).run();
    throw notLinked();
  }
  const qr = response.ok ? qrPayload.safeParse(await json(response)) : null;
  if (!qr?.success) throw unavailable();
  const renewed = issuedSession(response, now);
  if (renewed) {
    await deps.db
      .prepare('UPDATE unibus_session SET session=?, expires_at=?, updated_at=? WHERE user_id=? AND session=?')
      .bind(await seal(deps.secret, userId, renewed.value), renewed.expiresAt, now, userId, row.session)
      .run();
  }

  return Response.json(
    { value: JSON.stringify({ content: qr.data.content, expire: qr.data.expire }), expires_at: qr.data.expire },
    { headers: NO_STORE },
  );
}

/**
 * 연결을 끊는다. 저장한 세션을 지우면 끝난 것이고, 유니버스 쪽 로그아웃은 응답을 기다리지 않는다.
 * 유니버스가 느리거나 죽어 있어도 연결 해제가 늦어지지 않는다.
 */
async function unlink(deps: UnibusDependencies, userId: number, now: number): Promise<Response> {
  // 지우면서 가져온다. 뒤이어 들어온 요청이 이 세션을 다시 쓰지 못한다.
  const row = await deps.db
    .prepare('DELETE FROM unibus_session WHERE user_id=? RETURNING session, expires_at')
    .bind(userId)
    .first<{ session: string; expires_at: number }>();
  const value = row && row.expires_at > now ? await open(deps.secret, userId, row.session) : null;
  if (value) {
    deps.later(
      upstream(deps, 'Auth', 'logout', { headers: { Cookie: `${UPSTREAM_COOKIE}=${value}` } }).catch(() => null),
    );
  }

  return new Response(null, { status: 204, headers: NO_STORE });
}

/** `/api/unibus/session`(PUT·DELETE)과 `/api/unibus/qrcode`(GET). 그 밖의 메서드는 405다. */
export async function handleUnibus(
  request: Request,
  resource: 'session' | 'qrcode',
  deps: UnibusDependencies,
): Promise<Response> {
  const now = deps.now ?? Date.now();
  const action = `${request.method} ${resource}`;
  if (action !== 'PUT session' && action !== 'DELETE session' && action !== 'GET qrcode') {
    return failure(405, 'METHOD_NOT_ALLOWED', '지원하지 않는 요청입니다.');
  }
  try {
    const user = await koinUserId(request, deps);
    if (user instanceof Response) return user;
    if (action === 'GET qrcode') return await qrcode(deps, user, now);
    if (action === 'DELETE session') return await unlink(deps, user, now);

    return await link(deps, user, await request.json().catch(() => null), now);
  } catch (error) {
    if (error instanceof UnibusError) return failure(error.status, error.code, error.message);
    throw error;
  }
}
