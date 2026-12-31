import { parse, type DefaultTreeAdapterMap } from 'parse5';

const BASE = 'https://portal.koreatech.ac.kr';
// 151·21은 익명 목록 대신 로그인 안내가 돌아오므로 공개 게시판만 조회한다.
const BOARD: Readonly<Record<number, number>> = { 5: 14, 6: 15, 7: 16 };
const PAGE_SIZE = 50;
const MAX_PAGES = 20;
const MAX_PAGE_BYTES = 1024 * 1024;
const TIMEOUT_MS = 20_000;

type Node = DefaultTreeAdapterMap['node'];
type Element = Extract<Node, { tagName: string }>;
export type PortalView = { title: string; hit: number };

export const isPortalBoard = (boardId: number): boolean =>
  Number.isSafeInteger(boardId) && Object.hasOwn(BOARD, boardId);

const positive = (value: string | null): number | null => {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
};

/** KOIN v2의 원본 링크만 게시판별 아우누리 글 번호로 연결한다. */
export function portalPostNumber(boardId: number, url: unknown): number | null {
  if (!isPortalBoard(boardId) || typeof url !== 'string' || !url.startsWith(`${BASE}/ctt/bb/bulletin?`)) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (
    parsed.origin !== BASE ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/ctt/bb/bulletin' ||
    parsed.hash ||
    parsed.searchParams.size < 3 ||
    [...parsed.searchParams.keys()].some(
      (key) => !['b', 'p', 'dm', 'ls', 'ln'].includes(key) || parsed.searchParams.getAll(key).length !== 1,
    ) ||
    parsed.searchParams.get('b') !== String(BOARD[boardId]) ||
    parsed.searchParams.get('dm') !== 'r' ||
    (parsed.searchParams.has('ls') && positive(parsed.searchParams.get('ls')) === null) ||
    (parsed.searchParams.has('ln') && positive(parsed.searchParams.get('ln')) === null)
  )
    return null;
  return positive(parsed.searchParams.get('p'));
}

function validDay(value: string): boolean {
  if (!/^\d{4}-(0[1-9]|1[0-2])-(0[1-9]|[12]\d|3[01])$/.test(value)) return false;
  const timestamp = Date.parse(`${value}T00:00:00Z`);
  return Number.isFinite(timestamp) && new Date(timestamp).toISOString().slice(0, 10) === value;
}

const attr = (node: Element, name: string) => node.attrs.find((item) => item.name === name)?.value;
const classes = (node: Element) => (attr(node, 'class') ?? '').split(/\s+/);
const element = (node: Node): node is Element => 'tagName' in node;

function descendants(node: Node, visit: (node: Element) => void): void {
  if (element(node)) visit(node);
  if ('childNodes' in node) for (const child of node.childNodes) descendants(child, visit);
}

function text(node: Node): string {
  if (node.nodeName === '#text' && 'value' in node) return node.value;
  if (element(node) && ['script', 'style', 'img'].includes(node.tagName)) return '';
  return 'childNodes' in node ? node.childNodes.map(text).join('') : '';
}

function cell(row: Element, className: string): Element | null {
  const matches = row.childNodes.filter(
    (node): node is Element => element(node) && node.tagName === 'td' && classes(node).includes(className),
  );
  return matches.length === 1 ? matches[0] : null;
}

function rowValue(row: Element, boardId: number): { post: number; day: string; view: PortalView } | null {
  const seq = cell(row, 'bc-s-post_seq');
  const day = cell(row, 'bc-s-cre_dt');
  const visits = cell(row, 'bc-s-visit_cnt');
  const title = cell(row, 'bc-s-title');
  if (!seq || !day || !visits || !title) return null;
  const post = positive(text(seq).trim());
  const dayValue = text(day).trim();
  const hitValue = text(visits).trim();
  const titleValue = text(title)
    .replace(/[\s\u00a0]+/gu, ' ')
    .trim()
    .normalize('NFC');
  if (!post || !validDay(dayValue) || !/^(?:0|[1-9]\d{0,2}(?:,\d{3})+|[1-9]\d*)$/.test(hitValue) || !titleValue)
    return null;
  let link: URL;
  try {
    link = new URL(attr(row, 'data-url') ?? '', BASE);
  } catch {
    return null;
  }
  if (portalPostNumber(boardId, link.href) !== post) return null;
  const hit = Number(hitValue.replaceAll(',', ''));
  return Number.isSafeInteger(hit) ? { post, day: dayValue, view: { title: titleValue, hit } } : null;
}

function listing(html: string, boardId: number, page: number) {
  const document = parse(html);
  let table: Element | null = null;
  let next = false;
  descendants(document, (node) => {
    if (node.tagName === 'table' && attr(node, 'id') === 'boardTypeList') table = node;
    if (node.tagName !== 'a') return;
    let href: URL;
    try {
      href = new URL(attr(node, 'href') ?? '', BASE);
    } catch {
      return;
    }
    if (
      href.origin === BASE &&
      href.pathname === '/ctt/bb/bulletin' &&
      href.searchParams.get('b') === String(BOARD[boardId]) &&
      href.searchParams.get('ln') === String(page + 1) &&
      href.searchParams.get('ls') === String(PAGE_SIZE) &&
      href.searchParams.get('dm') === 'm'
    )
      next = true;
  });
  // 로그인 안내(HTTP 200)나 오류 화면을 빈 날짜로 취급하면 안 된다.
  if (!table) throw new Error('Portal listing unavailable');
  const rows: Element[] = [];
  descendants(table, (node) => {
    if (node.tagName === 'tr' && attr(node, 'data-name') === 'post_list') rows.push(node);
  });
  return { rows, next };
}

async function boundedHtml(url: string, read: typeof fetch, signal: AbortSignal): Promise<string> {
  let response: Response;
  try {
    response = await read(url, { redirect: 'manual', signal });
  } catch {
    throw new Error('Portal listing request failed');
  }
  if (!response.ok || response.redirected || (response.url && response.url !== url))
    throw new Error('Portal listing unavailable');
  const type = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (type && !/^(?:text\/html|application\/xhtml\+xml)(?:\s*;|$)/.test(type))
    throw new Error('Portal listing has an unexpected media type');
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_PAGE_BYTES))
    throw new Error('Portal listing exceeds size limit');
  if (!response.body) throw new Error('Portal listing unavailable');
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let bytes = 0;
  let html = '';
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_PAGE_BYTES) throw new Error('Portal listing exceeds size limit');
      html += decoder.decode(value, { stream: true });
    }
    return html + decoder.decode();
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error('Portal listing could not be read within limits');
  } finally {
    reader.releaseLock();
  }
}

/** 날짜는 아우누리의 현지 등록일(KST)이며 조회 실패는 빈 Map 대신 예외로 반환한다. */
export async function readPortalViews(
  boardId: number,
  date: string,
  read: typeof fetch = fetch,
): Promise<Map<number, PortalView>> {
  if (!isPortalBoard(boardId) || !validDay(date)) throw new RangeError('Invalid portal board or date');
  const views = new Map<number, PortalView>();
  const seen = new Map<number, { day: string; view: PortalView }>();
  const ambiguous = new Set<number>();
  const signal = AbortSignal.timeout(TIMEOUT_MS);
  for (let page = 1; page <= MAX_PAGES; page++) {
    const url = `${BASE}/ctt/bb/bulletin?b=${BOARD[boardId]}&ls=${PAGE_SIZE}&ln=${page}`;
    const { rows, next } = listing(await boundedHtml(url, read, signal), boardId, page);
    let older = false;
    for (const row of rows) {
      const value = rowValue(row, boardId);
      if (!value) continue;
      // 고정글은 과거 날짜라도 일반글의 날짜 순서가 끝났다는 증거가 아니다.
      const pinned = classes(row).includes('bc-s-post-notice');
      if (!pinned && value.day < date) older = true;
      if (ambiguous.has(value.post)) continue;
      const previous = seen.get(value.post);
      if (
        previous &&
        (previous.day !== value.day || previous.view.title !== value.view.title || previous.view.hit !== value.view.hit)
      ) {
        views.delete(value.post);
        ambiguous.add(value.post);
        continue;
      }
      seen.set(value.post, value);
      if (value.day === date) views.set(value.post, value.view);
    }
    if (older || !next) return views;
  }
  throw new Error('Portal listing exceeds page limit');
}
