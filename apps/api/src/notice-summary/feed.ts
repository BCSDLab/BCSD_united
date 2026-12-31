import { noticeBodyVersion } from '@koin/notice-source';
import { parse, type DefaultTreeAdapterMap } from 'parse5';
import type { ArticleAiSummaryDto, SummarySource } from '@api/domains/community/summary';
import { summaryItems } from './contract';
import { portalPostNumber } from './portal';
import { posterUrl } from './poster';

export type Notice = {
  id: number;
  boardId: number;
  title: string;
  registeredAt: string;
  updatedAt: string;
};

const API = 'https://api.koreatech.in';
const PAGE_SIZE = 50;
const MAX_RESPONSE_BYTES = 16 * 1024 * 1024; // Portal HTML can exceed 4 MiB before JSON escaping.
const MAX_SOURCE_CHARS = 100_000;
const TIMEOUT_MS = 15_000;
// boardId=4 is a virtual aggregate. These are its public notice boards, not the
// community boards (1-3) or lost items (14).
const NOTICE_BOARDS: Record<number, true> = { 5: true, 6: true, 7: true, 8: true, 9: true, 12: true, 13: true };

type RecordValue = Record<string, unknown>;
const record = (value: unknown): value is RecordValue =>
  value !== null && typeof value === 'object' && !Array.isArray(value);
const positiveId = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) > 0;
const count = (value: unknown): value is number => Number.isSafeInteger(value) && (value as number) >= 0;
const date = (value: unknown): value is string =>
  typeof value === 'string' && /^\d{4}-\d{2}-\d{2}(?: \d{2}:\d{2}:\d{2})?$/.test(value);
const validBoard = (value: unknown): value is number =>
  typeof value === 'number' && Object.hasOwn(NOTICE_BOARDS, value);

async function boundedText(url: string, read: typeof fetch, kind: 'json' | 'content'): Promise<string> {
  let response: Response;
  try {
    // No inbound headers: the Worker only requests public resources and never follows a redirect.
    response = await read(url, { redirect: 'manual', signal: AbortSignal.timeout(TIMEOUT_MS) });
  } catch {
    throw new Error('KOIN source request failed');
  }
  if (!response.ok || response.redirected || (response.url && response.url !== url))
    throw new Error('KOIN source unavailable');
  const type = response.headers.get('content-type')?.toLowerCase() ?? '';
  if (
    kind === 'json'
      ? !/^application\/(?:json|[\w.+-]+\+json)(?:\s*;|$)/.test(type)
      : !!type && !/^(?:text\/(?:html|plain)|application\/xhtml\+xml)(?:\s*;|$)/.test(type)
  )
    throw new Error('KOIN source has an unexpected media type');
  const length = response.headers.get('content-length');
  if (length !== null && (!/^\d+$/.test(length) || Number(length) > MAX_RESPONSE_BYTES))
    throw new Error('KOIN source exceeds size limit');
  if (!response.body) return '';
  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let bytes = 0;
  let text = '';
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_RESPONSE_BYTES) throw new Error('KOIN source exceeds size limit');
      text += decoder.decode(value, { stream: true });
    }
    return text + decoder.decode();
  } catch {
    await reader.cancel().catch(() => {});
    throw new Error('KOIN source could not be read within limits');
  } finally {
    reader.releaseLock();
  }
}

async function json(url: string, read: typeof fetch): Promise<RecordValue> {
  let value: unknown;
  try {
    value = JSON.parse(await boundedText(url, read, 'json'));
  } catch (error) {
    if (error instanceof SyntaxError) throw new Error('KOIN source returned invalid JSON');
    throw error;
  }
  if (!record(value)) throw new Error('KOIN source returned an invalid object');
  return value;
}

export async function listNotices(
  page: number,
  read: typeof fetch = fetch,
): Promise<{ notices: Notice[]; hasMore: boolean }> {
  if (!positiveId(page)) throw new RangeError('Invalid notice page');
  const result = await json(`${API}/articles?boardId=4&page=${page}&limit=${PAGE_SIZE}`, read);
  if (
    !Array.isArray(result.articles) ||
    !count(result.total_page) ||
    !count(result.total_count) ||
    !count(result.current_count) ||
    result.current_page !== page ||
    result.articles.length > PAGE_SIZE ||
    result.current_count !== result.articles.length
  )
    throw new Error('KOIN source returned invalid pagination');
  const notices: Notice[] = [];
  for (const row of result.articles) {
    if (
      !record(row) ||
      !positiveId(row.id) ||
      !validBoard(row.board_id) ||
      typeof row.title !== 'string' ||
      !row.title.trim() ||
      !date(row.registered_at) ||
      !date(row.updated_at) ||
      row.is_reported === true
    )
      continue;
    notices.push({
      id: row.id,
      boardId: row.board_id,
      title: row.title,
      registeredAt: row.registered_at.slice(0, 10),
      updatedAt: row.updated_at,
    });
  }
  return { notices, hasMore: page < result.total_page };
}

type HtmlNode = DefaultTreeAdapterMap['node'];
const ignored: Record<string, true> = {
  head: true,
  script: true,
  style: true,
  template: true,
  noscript: true,
  nav: true,
  header: true,
  footer: true,
  aside: true,
  form: true,
  iframe: true,
  object: true,
  svg: true,
};
const blocks: Record<string, true> = {
  address: true,
  article: true,
  blockquote: true,
  br: true,
  dd: true,
  div: true,
  dl: true,
  dt: true,
  h1: true,
  h2: true,
  h3: true,
  h4: true,
  h5: true,
  h6: true,
  hr: true,
  li: true,
  main: true,
  ol: true,
  p: true,
  pre: true,
  section: true,
  table: true,
  tbody: true,
  td: true,
  th: true,
  tr: true,
  ul: true,
};

function noticeBody(html: string) {
  const document = parse(html);
  let region: HtmlNode | undefined;
  let body: HtmlNode | undefined;
  const find = (node: HtmlNode): void => {
    if ('tagName' in node) {
      if (node.tagName === 'body') body = node;
      if (node.attrs.some((attr) => attr.name === 'class' && attr.value.split(/\s+/).includes('bc-s-post-ctnt-area')))
        region ??= node;
    }
    if ('childNodes' in node) for (const child of node.childNodes) find(child);
  };
  find(document);
  const parts: string[] = [];
  const images = new Set<string>();
  const walk = (node: HtmlNode): void => {
    if (node.nodeName === '#text' && 'value' in node) {
      parts.push(node.value);
      return;
    }
    if ('tagName' in node && ignored[node.tagName]) return;
    if ('tagName' in node && node.tagName === 'img') {
      const url = posterUrl(node.attrs.find((attr) => attr.name === 'src')?.value ?? '');
      if (url) images.add(url);
      return;
    }
    const block = 'tagName' in node && !!blocks[node.tagName];
    if (block) parts.push(' ');
    if ('childNodes' in node) for (const child of node.childNodes) walk(child);
    if (block) parts.push(' ');
  };
  walk(region ?? body ?? document);
  const text = parts
    .join('')
    .normalize('NFC')
    .replace(/[\s\u00a0]+/gu, ' ')
    .trim();
  // Don't send decorative images alongside a normal text notice.
  const posterOnly = !text || (text.length <= 120 && /첨부|붙임|파일|문서|이미지/.test(text));
  return { text, posters: posterOnly ? [...images] : [] };
}

function contentUrl(content: string): string | null {
  const value = content.trim();
  if (!/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(value) || /\s/.test(value)) return null;
  if (!value.startsWith('https://')) throw new Error('KOIN content URL is not allowed');
  let url: URL;
  try {
    url = new URL(value);
  } catch {
    throw new Error('Invalid KOIN content URL');
  }
  if (
    url.origin !== 'https://static.koreatech.in' ||
    url.username ||
    url.password ||
    url.search ||
    url.hash ||
    !/^\/articles\/content\/board_\d+\/[\w-]+\.txt$/.test(url.pathname)
  )
    throw new Error('KOIN content URL is not allowed');
  return url.href;
}

export interface NoticeSource extends SummarySource {
  title: string;
  registeredAt: string;
  html: string;
  posters: string[];
  version: string | null;
  bodyVersion: string;
  portalNum: number | null;
  existing: ArticleAiSummaryDto['items'];
}

export async function readNoticeSource(
  notice: Pick<Notice, 'id' | 'boardId'>,
  read: typeof fetch = fetch,
): Promise<NoticeSource> {
  if (!positiveId(notice.id) || !validBoard(notice.boardId)) throw new RangeError('Invalid notice identity');
  const result = await json(`${API}/v2/articles/${notice.id}`, read);
  if (
    result.id !== notice.id ||
    result.board_id !== notice.boardId ||
    !validBoard(result.board_id) ||
    typeof result.title !== 'string' ||
    !result.title.trim() ||
    !date(result.registered_at) ||
    !date(result.updated_at) ||
    typeof result.content !== 'string'
  )
    throw new Error('KOIN notice identity or content changed');
  let content = result.content;
  const url = contentUrl(content);
  if (url) content = await boundedText(url, read, 'content');
  const { text: cleaned, posters } = noticeBody(content);
  const title = result.title.normalize('NFC').trim();
  const fingerprintInput = [title, cleaned, ...posters].join('\n');
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(fingerprintInput));
  const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const contentText = cleaned.slice(0, MAX_SOURCE_CHARS);
  const existing = summaryItems.safeParse(
    record(result.ai_summary) && result.ai_summary.status === 'SUCCESS' ? result.ai_summary.items : [],
  );
  return {
    html: content,
    posters,
    bodyVersion: await noticeBodyVersion(content),
    portalNum: portalPostNumber(notice.boardId, result.url),
    version:
      typeof result.translation_source_version === 'string' && /^[a-f0-9]{64}$/.test(result.translation_source_version)
        ? result.translation_source_version
        : null,
    existing: existing.success ? existing.data : [],
    articleId: notice.id,
    title,
    content: contentText,
    contentText,
    author: typeof result.author === 'string' ? result.author : null,
    registeredAt: result.registered_at,
    updatedAt: result.updated_at,
    attachments: [],
    attachmentTexts: [],
    hasTemporaryAttachmentFailure: false,
    fingerprint,
  };
}
