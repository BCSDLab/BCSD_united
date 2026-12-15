import { sql } from 'drizzle-orm';
import type { Hono } from 'hono';
import { z } from 'zod';
import { base64Url, requirePrincipal } from '@api/auth';
import type { Database } from '@api/db/client';
import { ApiError } from '@api/errors';
import type { ApiEnv, Bindings } from '@api/runtime';

/**
 * 통학버스 예약 서비스(유니버스)의 탑승 QR을 KOIN에서 보여 주기 위한 연결.
 * - 유니버스 세션 쿠키는 SameSite 미지정(Lax)이라 다른 사이트의 요청에는 실리지 않는다. 그래서 서버가 대신 호출한다.
 * - 비밀번호는 연결 요청에 한 번 전달만 하고 저장하지 않는다. 유니버스가 준 세션 값만 암호화해 D1에 둔다.
 * - 아이디·비밀번호·세션 값·QR 내용은 로그와 오류 응답에 싣지 않는다.
 */
const UPSTREAM = 'https://koreatech.unibus.kr/api/v1/index.php';
const UPSTREAM_COOKIE = 'UNIBUS-KOREATECH-MOBILE';
const TIMEOUT_MS = 8000;
// 유니버스 세션은 약 120일 유지된다. 응답에 만료가 없거나 더 길면 이 값으로 자른다.
const MAX_AGE_MS = 120 * 24 * 60 * 60 * 1000;
// 쿠키 값으로 그대로 실을 수 있는 문자만 받는다(구분자·공백·제어 문자 제외).
const SESSION_VALUE = /^[\x21\x23-\x2b\x2d-\x3a\x3c-\x5b\x5d-\x7e]{1,4096}$/;
const encoder = new TextEncoder();
const decoder = new TextDecoder();

const credentials = z.object({ id: z.string().trim().min(1).max(100), password: z.string().min(1).max(100) });
const qrPayload = z.object({ content: z.string().min(1), expire: z.number().int().positive() });

const unavailable = () => new ApiError(502, 'UNIBUS_UNAVAILABLE', '통학버스 예약 서비스에 연결하지 못했습니다.');
const notLinked = () => new ApiError(404, 'UNIBUS_NOT_LINKED', '통학버스 예약 계정을 연결해 주세요.');

function upstream(ctrl: string, action: string, init: RequestInit = {}): Promise<Response> {
  return fetch(`${UPSTREAM}?ctrl=${ctrl}&action=${action}`, {
    ...init,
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

// 서명 키에서 용도를 분리해 파생한다. 사용자 ID를 AAD로 묶어 다른 사용자의 행에 옮겨 붙인 값은 풀리지 않는다.
async function sessionKey(env: Bindings): Promise<CryptoKey> {
  if (!env.JWT_SECRET) throw new ApiError(503, 'AUTH_CONFIGURATION_ERROR', 'JWT 서명 키가 설정되지 않았습니다.');
  const material = await crypto.subtle.importKey('raw', encoder.encode(env.JWT_SECRET), 'HKDF', false, ['deriveKey']);
  return crypto.subtle.deriveKey(
    { name: 'HKDF', hash: 'SHA-256', salt: new Uint8Array(), info: encoder.encode('koin:unibus-session:v1') },
    material,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  );
}

async function seal(env: Bindings, userId: number, value: string): Promise<string> {
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const cipher = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: encoder.encode(String(userId)) },
    await sessionKey(env),
    encoder.encode(value),
  );
  const sealed = new Uint8Array(iv.length + cipher.byteLength);
  sealed.set(iv);
  sealed.set(new Uint8Array(cipher), iv.length);
  return base64Url(sealed);
}

async function open(env: Bindings, userId: number, sealed: string): Promise<string | null> {
  try {
    const bytes = Uint8Array.from(atob(sealed.replaceAll('-', '+').replaceAll('_', '/')), (char) => char.charCodeAt(0));
    const plain = await crypto.subtle.decrypt(
      { name: 'AES-GCM', iv: bytes.subarray(0, 12), additionalData: encoder.encode(String(userId)) },
      await sessionKey(env),
      bytes.subarray(12),
    );
    return decoder.decode(plain);
  } catch (error) {
    if (error instanceof ApiError) throw error;
    // 키가 바뀌었거나 값이 손상됐다. 연결이 없는 것으로 본다.
    return null;
  }
}

async function save(
  db: Database,
  env: Bindings,
  userId: number,
  session: { value: string; expiresAt: number },
  now: number,
) {
  const sealed = await seal(env, userId, session.value);
  await db.run(
    sql`INSERT INTO native_unibus_session(user_id,session,expires_at,updated_at) VALUES(${userId},${sealed},${session.expiresAt},${now}) ON CONFLICT(user_id) DO UPDATE SET session=excluded.session, expires_at=excluded.expires_at, updated_at=excluded.updated_at`,
  );
}

/** 저장된 연결. `sealed`는 조회 당시의 행을 가리키는 값으로, 그 뒤의 갱신·삭제 조건에 쓴다. */
async function stored(
  db: Database,
  env: Bindings,
  userId: number,
  now: number,
): Promise<{ sealed: string; value: string } | null> {
  const rows = await db.all<{ session: string }>(
    sql`SELECT session FROM native_unibus_session WHERE user_id=${userId} AND expires_at > ${now}`,
  );
  const sealed = rows[0]?.session;
  const value = sealed === undefined ? null : await open(env, userId, sealed);
  return sealed !== undefined && value !== null ? { sealed, value } : null;
}

/** 유니버스에 로그인해 세션을 저장한다. 계정이 틀리면 유니버스 안내 문구를 그대로 전한다. */
export async function linkUnibus(db: Database, env: Bindings, userId: number, body: unknown, now = Date.now()) {
  const { id, password } = credentials.parse(body);
  const response = await upstream('Auth', 'login', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ id, pass: password }),
  });
  if (response.status === 400 || response.status === 401) {
    const reason = z.object({ msg: z.string().max(200) }).safeParse(await response.json().catch(() => null));
    // 401은 KOIN 로그인 만료를 뜻하므로 쓰지 않는다.
    throw new ApiError(
      400,
      'UNIBUS_LOGIN_FAILED',
      reason.success ? reason.data.msg : '아이디 또는 비밀번호를 확인해 주세요.',
    );
  }
  const session = response.ok ? issuedSession(response, now) : null;
  if (!session) throw unavailable();
  await save(db, env, userId, session, now);
}

/** 탑승 QR. value는 유니버스 화면이 QR로 그리는 것과 같은 값(응답에서 표시용 필드를 뺀 JSON)이다. */
export async function readUnibusQr(db: Database, env: Bindings, userId: number, now = Date.now()) {
  const link = await stored(db, env, userId, now);
  if (!link) throw notLinked();
  const response = await upstream('QrCode', 'qrcode', { headers: { Cookie: `${UPSTREAM_COOKIE}=${link.value}` } });
  // 유니버스를 기다리는 동안 사용자가 연결을 끊거나 다른 계정으로 다시 연결했을 수 있다.
  // 이 응답은 조회 당시의 행에만 적용한다: 끊은 연결을 되살리지 않고, 새 연결을 지우거나 덮어쓰지 않는다.
  if (response.status === 401 || response.status === 403) {
    await db.run(sql`DELETE FROM native_unibus_session WHERE user_id=${userId} AND session=${link.sealed}`);
    throw notLinked();
  }
  const qr = response.ok ? qrPayload.safeParse(await response.json().catch(() => null)) : null;
  if (!qr?.success) throw unavailable();
  const renewed = issuedSession(response, now);
  if (renewed) {
    const sealed = await seal(env, userId, renewed.value);
    await db.run(
      sql`UPDATE native_unibus_session SET session=${sealed}, expires_at=${renewed.expiresAt}, updated_at=${now} WHERE user_id=${userId} AND session=${link.sealed}`,
    );
  }
  return {
    value: JSON.stringify({ content: qr.data.content, expire: qr.data.expire }),
    expires_at: qr.data.expire,
  };
}

/**
 * 연결을 끊는다. 저장한 세션을 지우면 끝난 것이고, 유니버스 쪽 로그아웃은 응답을 기다리지 않고 `later`에 맡긴다.
 * 유니버스가 느리거나 죽어 있어도 연결 해제가 늦어지지 않는다.
 */
export async function unlinkUnibus(
  db: Database,
  env: Bindings,
  userId: number,
  later: (work: Promise<unknown>) => void,
  now = Date.now(),
) {
  // 지우면서 가져온다. 뒤이어 들어온 요청이 이 세션을 다시 쓰지 못한다.
  const rows = await db.all<{ session: string; expires_at: number }>(
    sql`DELETE FROM native_unibus_session WHERE user_id=${userId} RETURNING session, expires_at`,
  );
  const [row] = rows;
  const value = row && row.expires_at > now ? await open(env, userId, row.session) : null;
  if (value) {
    later(upstream('Auth', 'logout', { headers: { Cookie: `${UPSTREAM_COOKIE}=${value}` } }).catch(() => null));
  }
}

export function registerUnibus(app: Hono<ApiEnv>): void {
  app.put('/unibus/session', async (c) => {
    const principal = requirePrincipal(c);
    await linkUnibus(c.get('db'), c.env, principal.id, await c.req.json().catch(() => null));
    c.header('Cache-Control', 'no-store');
    return c.body(null, 204);
  });
  app.get('/unibus/qrcode', async (c) => {
    const principal = requirePrincipal(c);
    c.header('Cache-Control', 'no-store');
    return c.json(await readUnibusQr(c.get('db'), c.env, principal.id));
  });
  app.delete('/unibus/session', async (c) => {
    const principal = requirePrincipal(c);
    await unlinkUnibus(c.get('db'), c.env, principal.id, (work) => c.executionCtx.waitUntil(work));
    c.header('Cache-Control', 'no-store');
    return c.body(null, 204);
  });
}
