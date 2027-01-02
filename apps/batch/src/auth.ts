import { Rejected } from './source.ts';

const PORTAL_ORIGIN = 'https://portal.koreatech.ac.kr';
const ALLOWED_HOST = /(?:^|\.)koreatech\.ac\.kr$/i;
const IPV4 = /^(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)(?:\.(?:25[0-5]|2[0-4]\d|1\d\d|[1-9]?\d)){3}$/;

export type PortalCookie = { name: string; value: string; domain: string; path: string };
export type PortalRequest = (url: string, init?: RequestInit) => Promise<Response>;

function ensurePortalUrl(value: string): URL {
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Rejected('Invalid portal URL');
  }
  if (url.protocol !== 'https:' || !ALLOWED_HOST.test(url.hostname) || url.username || url.password) {
    throw new Rejected('Invalid portal URL');
  }
  return url;
}

function normalizeDomain(value: string): string {
  const domain = value.trim().toLowerCase();
  return domain.startsWith('.') ? domain.slice(1) : domain;
}

class CookieJar {
  cookies: PortalCookie[] = [];

  setFromResponse(response: Response, url: string): void {
    for (const header of response.headers.getSetCookie()) {
      const [pair, ...attributes] = header.split(';').map((part) => part.trim());
      const separator = pair.indexOf('=');
      if (separator <= 0) continue;
      const name = pair.slice(0, separator).trim();
      const value = pair.slice(separator + 1);
      let domain = new URL(url).hostname;
      let path = '/';
      let expired = false;
      for (const attribute of attributes) {
        const index = attribute.indexOf('=');
        const key = (index < 0 ? attribute : attribute.slice(0, index)).trim().toLowerCase();
        const raw = index < 0 ? '' : attribute.slice(index + 1).trim();
        if (key === 'domain' && raw) domain = normalizeDomain(raw);
        else if (key === 'path' && raw.startsWith('/')) path = raw;
        else if (key === 'max-age' && /^-?\d+$/.test(raw) && Number(raw) <= 0) expired = true;
        else if (key === 'expires') {
          const time = Date.parse(raw);
          if (!Number.isNaN(time) && time <= Date.now()) expired = true;
        }
      }
      this.remove(name, domain, path);
      if (expired || !value) continue;
      this.cookies.push({ name, value, domain, path });
    }
  }

  remove(name: string, domain: string, path: string): void {
    this.cookies = this.cookies.filter(
      (cookie) => !(cookie.name === name && cookie.domain === domain && cookie.path === path),
    );
  }

  set(name: string, value: string, domain: string, path = '/'): void {
    const normalized = normalizeDomain(domain);
    this.remove(name, normalized, path);
    this.cookies.push({ name, value, domain: normalized, path });
  }

  header(url: string): string {
    const parsed = new URL(url);
    const host = parsed.hostname.toLowerCase();
    return this.cookies
      .filter((cookie) => {
        const domainMatch = host === cookie.domain || host.endsWith(`.${cookie.domain}`);
        return domainMatch && parsed.pathname.startsWith(cookie.path);
      })
      .map((cookie) => `${cookie.name}=${cookie.value}`)
      .join('; ');
  }

  get(name: string, domain?: string): string | undefined {
    const normalized = domain ? normalizeDomain(domain) : null;
    return this.cookies.find((cookie) => cookie.name === name && (normalized === null || cookie.domain === normalized))
      ?.value;
  }
}

export class PortalSession {
  ip: string;
  jar = new CookieJar();

  constructor(ip: string) {
    this.ip = ip;
  }

  async request(url: string, init: RequestInit = {}): Promise<Response> {
    ensurePortalUrl(url);
    const headers = new Headers(init.headers);
    headers.set('X-Forwarded-For', this.ip);
    headers.set('X-Real-IP', this.ip);
    if (!headers.has('User-Agent')) headers.set('User-Agent', 'Mozilla/5.0');
    const cookie = this.jar.header(url);
    if (cookie) headers.set('Cookie', cookie);
    const response = await fetch(url, { ...init, headers, redirect: 'manual' });
    this.jar.setFromResponse(response, url);
    return response;
  }

  async follow(url: string, init: RequestInit = {}): Promise<Response> {
    let current = url;
    for (let redirects = 0; redirects <= 10; redirects++) {
      const response = await this.request(current, init);
      if (![301, 302, 303, 307, 308].includes(response.status)) return response;
      const location = response.headers.get('location');
      await response.body?.cancel();
      if (!location) throw new Rejected('Portal login rejected');
      current = ensurePortalUrl(new URL(location, current).href).href;
      if (response.status === 303) init = { ...init, method: 'GET', body: undefined };
    }
    throw new Rejected('Portal login rejected');
  }
}

async function requireLoginSuccess(response: Response): Promise<void> {
  if (response.status !== 200) {
    await response.body?.cancel();
    const message = `portal login: HTTP ${response.status}`;
    if (response.status >= 500 || response.status === 429 || response.status === 408) throw new Error(message);
    throw new Rejected('Portal login rejected');
  }
  let result: unknown;
  try {
    result = await response.json();
  } catch {
    throw new Rejected('Portal login rejected');
  }
  if (!result || typeof result !== 'object' || (result as { result?: unknown }).result !== 'true') {
    throw new Rejected('Portal login rejected');
  }
}

export async function loginPortal(env: Env): Promise<PortalSession> {
  const id = env.PORTAL_ID;
  const password = env.PORTAL_PASSWORD;
  const ip = env.PORTAL_IP;
  if (
    typeof id !== 'string' ||
    typeof password !== 'string' ||
    typeof ip !== 'string' ||
    !id ||
    !password ||
    /[\r\n]/.test(id + password) ||
    !IPV4.test(ip)
  ) {
    throw new Rejected('Portal authentication is not configured');
  }
  const session = new PortalSession(ip);
  try {
    const params = new URLSearchParams({
      login_id: id,
      login_pwd: password,
      login_type: '',
      login_empno: '',
      login_certDn: '',
      login_certChannel: '',
    });
    await requireLoginSuccess(await session.follow(`${PORTAL_ORIGIN}/ktp/login/checkLoginId.do?${params}`));
    session.jar.set('kut_login_type', 'id', 'portal.koreatech.ac.kr');
    await requireLoginSuccess(
      await session.follow(`${PORTAL_ORIGIN}/ktp/login/checkSecondLoginCert.do?login_id=${encodeURIComponent(id)}`),
    );
    await session.follow(`${PORTAL_ORIGIN}/exsignon/sso/sso_assert.jsp`);
    if (!session.jar.get('userEmpno')) throw new Rejected('Portal login incomplete');
    await session.follow('https://kut90.koreatech.ac.kr/ssoLogin_ext.jsp?&PGM_ID=CO::CO0998W&locale=ko');
    await session.follow('https://job.koreatech.ac.kr/');
    await session.follow('https://job.koreatech.ac.kr/Main/default.aspx');
    const auth = await session.follow(
      'https://tsso.koreatech.ac.kr/svc/tk/Auth.do?id=STEMS-JOB&ac=N&ifa=N&RelayState=%2fMain%2fdefault.aspx&',
    );
    if (auth.status !== 200) {
      await auth.body?.cancel();
      throw new Rejected('Portal login rejected');
    }
    const html = await auth.text();
    const pattern = /document\.cookie\s*=\s*"([^=]+)=([^;]+);/g;
    for (const match of html.matchAll(pattern)) {
      session.jar.set(match[1], match[2], 'job.koreatech.ac.kr');
    }
    await session.follow('https://job.koreatech.ac.kr/Career/');
    const portalSession = session.jar.get('JSESSIONID', 'portal.koreatech.ac.kr');
    for (const name of ['ASP.NET_SessionId', 'mauth', 'hn_ck_login']) {
      if (!session.jar.get(name)) throw new Rejected('Portal login incomplete');
    }
    if (!portalSession) throw new Rejected('Portal login incomplete');
    return session;
  } catch (error) {
    if (error instanceof Rejected) throw error;
    throw new Error('Portal login request failed');
  }
}
