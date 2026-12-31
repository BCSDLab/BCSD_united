import { mappedSourcePath } from './tail';
import type { App } from './types';

// Display public resource IDs, but not account, payment, conversation or applicant identifiers.
const RESOURCE =
  /^\/(?:store\/[1-9]\d{0,7}(?:\/(?:info|reviews|events))?|(?:articles|room|clubs)\/[1-9]\d{0,7}|api\/(?:v2\/)?(?:store|articles|room|lands|shops)\/[1-9]\d{0,7}(?:\/(?:info|menus|reviews|events|summary))?)$/;
const ROUTE_SEGMENTS = new Set(
  (
    '404 api v2 v3 abtest assign add agree applicants apply articles auth benefitstore bus cafeteria callvan campusinfo ' +
    'category chat city clubs course create department edit email event events express findid findpw found graduation ' +
    'health hot image info language lands list lost lost-item menus modify modifyinfo monitoring my-applications ' +
    'my-created-posts new notifications participants phone policy privacy profile qr qrcode recruitment report result ' +
    'review reviews room route school search setting shop shops shuttle signup store summary team timetable unibus ' +
    'webview order orders cart checkout cancel delivery campus outside detail users user me session login logout ' +
    'refresh academic-info students register verification check password data'
  ).split(' '),
);

/** Display route shape only; permission to navigate is independently checked by the replay harness. */
export function safePath(value: unknown): string | null {
  if (typeof value !== 'string' || value.length > 2000 || !value.startsWith('/') || value.startsWith('//')) return null;
  const path = value.split(/[?#]/, 1)[0].replace(/\/+$/, '') || '/';
  if (path === '/' || RESOURCE.test(path)) return path;
  if (path.includes('..') || /[\\\p{Cc}]/u.test(path)) return null;
  const parts = path.slice(1).split('/');
  if (parts.length > 10 || !ROUTE_SEGMENTS.has(parts[0])) return null;
  if (parts[0] === 'order' && ['result', 'cancel'].includes(parts[1]) && parts.length === 3)
    return `/order/${parts[1]}/:paymentId`;
  if (parts[0] === 'auth' && ['findpw', 'signup'].includes(parts[1]) && parts.length === 3)
    return `/auth/${parts[1]}/:step`;
  return '/' + parts.map((part) => (ROUTE_SEGMENTS.has(part) ? part : ':id')).join('/');
}

export function safeFrame(value: unknown, app: App): string | null {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return null;
  const frame = value as Record<string, unknown>;
  const filename = typeof frame.path === 'string' ? frame.path : frame.filename;
  if (typeof filename !== 'string') return null;
  const path = mappedSourcePath(filename.replace(/^app:\/\/\//, '').replace(/^\.\//, ''), app);
  const line = frame.line ?? frame.lineNo;
  const column = frame.column ?? frame.colNo;
  if (
    !path ||
    path.length > 180 ||
    !/^apps\/(?:web|api)\/src\/[A-Za-z0-9_.$()/-]+\.(?:ts|tsx|js|jsx)$/.test(path) ||
    !Number.isSafeInteger(line) ||
    (line as number) < 1 ||
    (line as number) > 1_000_000
  )
    return null;
  if (
    column !== undefined &&
    column !== null &&
    (!Number.isSafeInteger(column) || (column as number) < 0 || (column as number) > 10_000)
  )
    return null;
  return `${path}:${line}${column === undefined || column === null ? '' : `:${column}`}`;
}

// Preserve public bundle filenames referenced by a loader error, but never signed asset URLs.
const ASSET = /^(?:\/assets\/|\.\/|assets\/)[A-Za-z0-9_.$-]{1,140}\.(?:m?js|css)$/;
function assetName(input: string) {
  try {
    const url = new URL(input);
    return url.protocol === 'https:' &&
      ['koreatech.in', 'stage.koreatech.in'].includes(url.hostname) &&
      ASSET.test(url.pathname)
      ? url.pathname
      : '[주소]';
  } catch {
    return '[주소]';
  }
}

/** Keep provider wording while removing values that could identify people, sessions or credentials. */
export function safeMessage(value: unknown): string {
  if (typeof value !== 'string') return '';
  return (
    value
      .slice(0, 4000)
      .replace(/https?:\/\/[^\s<>"'`]+/gi, assetName)
      .replace(/\b(?:Bearer|Basic)\s+[^\s,;]+/gi, '[인증 정보]')
      .replace(/\b(?:authorization|set-cookie|cookie)\s*[:=]\s*[^\r\n]+/gi, '[인증 정보]')
      .replace(
        /(?:\b(?:password|passwd|secret|(?:access|refresh|id)?[_-]?token|api[_-]?key|email|username|student[_-]?(?:id|number)|phone)|학번|전화번호|비밀번호|이름)["']?\s*[:=]\s*(?:"[^"]*"|'[^']*'|[^\s,;]+)/gi,
        '[인증 정보]',
      )
      .replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi, '[이메일]')
      .replace(/@[\p{L}\p{N}_.-]+/gu, '[멘션]')
      .replace(/\b(?:\d{1,3}\.){3}\d{1,3}\b/g, '[IP]')
      .replace(
        /\b(?:sk-ant-[A-Za-z0-9_-]+|gh[pousr]_[A-Za-z0-9_]+|github_pat_[A-Za-z0-9_]+|eyJ[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+)\b/g,
        '[인증 정보]',
      )
      .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, '[식별자]')
      .replace(/\b[0-9a-f]{24,}\b/gi, '[식별자]')
      .replace(/\b(?=[a-zA-Z0-9_.+=-]{32,}\b)(?=[\w.+=-]*\d)[a-zA-Z0-9_.+=-]+/g, (part) =>
        ASSET.test(`./${part}`) ? part : '[식별자]',
      )
      .replace(
        /\b(?:userId|paymentId|orderId|customerId|accountId|sessionId|requestId)\s*[:=]\s*[^\s,;]+/gi,
        '[식별자]',
      )
      .replace(/\b(?:shopId|roomId|articleId)\s*[:=]\s*(?![1-9][0-9]*\b)[^\s,;]+/gi, '[식별자]')
      .replace(/\b[0-9]{7,}\b/g, '[식별자]')
      .replace(/(?:\+?82[- ]?)?0?1[016789][- ]?\d{3,4}[- ]?\d{4}/g, '[전화번호]')
      .replace(/(?:\.|assets)?\/[A-Za-z0-9_$/:.-]+(?:\?[^\s,;)}'"]+)?/g, (path) => {
        const file = path.split('?', 1)[0];
        return ASSET.test(file) ? file : (safePath(path) ?? '[경로]');
      })
      .replace(/<[^>]*>/g, '[표시 내용]')
      .replaceAll('<', '‹')
      .replaceAll('>', '›')
      .replaceAll('@', '＠')
      .replace(/`/g, '′')
      // eslint-disable-next-line no-control-regex
      .replace(/[\u0000-\u001f\u007f]/g, ' ')
      .replace(/\s+/g, ' ')
      .trim()
      .slice(0, 500)
  );
}
