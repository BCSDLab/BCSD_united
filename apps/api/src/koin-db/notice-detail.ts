import { noticeSource } from '@koin/notice-source';
import { ApiError } from '@api/errors';
import type { Bindings } from '@api/runtime';

const SCHOOL_BOARDS = new Set([5, 6, 7, 8, 12, 13]);
const BATCH_CONTENT =
  /^https:\/\/koin-notice-batch(?:-stage)?\.bcsdlab\.workers\.dev\/(articles\/content\/board_(5|6|7|8|12|13)\/[0-9a-f]{64}\.txt)$/;
const LEGACY_CONTENT = /^https:\/\/static\.koreatech\.in\/articles\/content\/board_[0-9]+\/[A-Za-z0-9_-]+\.txt$/;
const MAX_CONTENT_BYTES = 4 * 1024 * 1024;
const VISIT_MS = 60 * 60 * 1000;
const ICONS: Record<string, true> = {
  '📅': true,
  '🎯': true,
  '📍': true,
  '📝': true,
  '💰': true,
  '📌': true,
  '📎': true,
  '✅': true,
};
const DATE_TIME = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/;

interface NoticeRow {
  id: number;
  board_id: number;
  title: string;
  author: string;
  hit: number;
  portal_hit: number;
  registered_at: string;
  updated_at: string;
  is_deleted: number;
  is_notice: number;
  content: string | null;
  url: string | null;
}
interface Attachment {
  id: number;
  name: string;
  url: string;
  created_at: string;
  updated_at: string;
}
interface SummaryItem {
  icon: string;
  text: string;
}
interface SummaryRow {
  status: string;
  source_fingerprint: string | null;
  summary_json: string | null;
  archive_items: string | null;
}

function notFound(): never {
  throw new ApiError(404, '', '게시글이 존재하지 않습니다.');
}

async function sha256(value: string): Promise<string> {
  const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value));
  return Array.from(new Uint8Array(bytes), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

async function boundedText(response: Response): Promise<string> {
  if (!response.ok || !response.body) throw new Error('Notice content unavailable');
  if (Number(response.headers.get('Content-Length')) > MAX_CONTENT_BYTES) {
    await response.body.cancel();
    throw new Error('Notice content too large');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let content = '';
  let size = 0;
  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > MAX_CONTENT_BYTES) throw new Error('Notice content too large');
      content += decoder.decode(value, { stream: true });
    }
  } catch (error) {
    await reader.cancel();
    throw error;
  } finally {
    reader.releaseLock();
  }
  return content + decoder.decode();
}

async function resolveContent(
  content: string | null,
  boardId: number,
  bucket: R2Bucket | undefined,
): Promise<string | null> {
  if (content === null) return null;
  const trimmed = content.trim();
  const batch = BATCH_CONTENT.exec(trimmed);
  if (batch && Number(batch[2]) === boardId) {
    if (!bucket) throw new Error('Notice content bucket unavailable');
    const object = await bucket.get(batch[1]!);
    if (!object || object.size > MAX_CONTENT_BYTES) throw new Error('Notice content unavailable');
    return boundedText(new Response(object.body));
  }
  if (LEGACY_CONTENT.test(trimmed)) {
    const response = await fetch(trimmed, { redirect: 'manual', signal: AbortSignal.timeout(5_000) });
    if (response.status !== 200) {
      await response.body?.cancel();
      throw new Error(`Legacy notice body: HTTP ${response.status}`);
    }
    return boundedText(response);
  }
  // Other URLs are never fetched. Inline HTML is returned exactly as stored by Java.
  return content;
}

function parseItems(json: string | null): SummaryItem[] {
  if (!json) return [];
  let value: unknown;
  try {
    value = JSON.parse(json);
  } catch {
    return [];
  }
  if (!Array.isArray(value)) return [];
  const items: SummaryItem[] = [];
  for (const item of value) {
    if (!item || typeof item !== 'object' || typeof item.icon !== 'string' || typeof item.text !== 'string') return [];
    const icon = item.icon;
    const text = item.text.trim();
    if (!ICONS[icon] || !text || `${icon} ${text}`.length > 220) return [];
    items.push({ icon, text });
    if (items.length > 3) return [];
  }
  return items;
}

const CONTAINER_STYLE =
  "max-width:100%;margin:24px 0 28px;padding:0;background-color:transparent;color:#292e36;font-family:pretendard,-apple-system,BlinkMacSystemFont,'Apple SD Gothic Neo','Noto Sans KR',sans-serif;letter-spacing:0;text-align:left;text-indent:0;white-space:normal;box-sizing:border-box;";
const TITLE_STYLE = 'margin:0 0 15px;color:#17191d;font-size:16px;font-weight:700;line-height:1.5;';
const LABEL_STYLE = 'display:inline-block;padding:0 0 6px;border-bottom:2px solid #0054a6;';
const LINE_STYLE =
  'display:flex;align-items:flex-start;gap:8px;color:#343942;font-size:15px;font-weight:400;line-height:1.7;word-break:keep-all;word-wrap:break-word;overflow-wrap:break-word;';
const ICON_STYLE = 'display:block;flex:0 0 20px;width:20px;text-align:left;';
const TEXT_STYLE = 'display:block;min-width:0;flex:1 1 auto;';
const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');

function prependSummary(content: string | null, items: SummaryItem[]): string | null {
  if (!items.length) return content;
  let markup = `<div class="ai-summary" role="note" aria-label="AI 요약" lang="ko" style="${CONTAINER_STYLE}">\n`;
  markup += `  <p style="${TITLE_STYLE}">\n    <span style="${LABEL_STYLE}">AI 요약</span>\n  </p>\n`;
  for (const [index, item] of items.entries()) {
    markup += `  <p style="${LINE_STYLE}${index === items.length - 1 ? 'margin:0;' : 'margin:0 0 11px;'}">\n`;
    markup += `    <span aria-hidden="true" style="${ICON_STYLE}">${escapeHtml(item.icon)}</span>\n`;
    markup += `    <span style="${TEXT_STYLE}">${escapeHtml(item.text)}</span>\n  </p>\n`;
  }
  return `${markup}</div>\n${content ?? ''}`;
}

/** Java's publication tuple is (registered_at,id); the optional board changes only the neighbor filter. */
function neighborQuery(boardId: number | undefined, previous: boolean): string {
  const filter = boardId === undefined ? '' : boardId === 4 ? 'AND is_notice=1' : 'AND board_id=?';
  const direction = previous ? '<' : '>';
  const order = previous ? 'DESC' : 'ASC';
  return `SELECT id FROM notice_articles WHERE is_deleted=0 ${filter}
    AND (registered_at,id) ${direction} (?,?) ORDER BY registered_at ${order},id ${order} LIMIT 1`;
}

export async function readNoticeDetail(
  request: Request,
  env: Bindings,
  id: number,
  boardId: number | undefined,
  view: 'v1' | 'v2' | 'translation-source',
  now: number,
): Promise<Response | null> {
  const article = await env.DB.prepare(
    'SELECT id,board_id,title,author,hit,portal_hit,registered_at,updated_at,is_deleted,is_notice,content,url FROM notice_articles WHERE id=?',
  )
    .bind(id)
    .first<NoticeRow>();
  if (!article || !SCHOOL_BOARDS.has(article.board_id)) {
    if (view === 'translation-source' || (!article && id >= 1_000_000_000)) notFound();
    return null;
  }
  if (article.is_deleted) notFound();
  if (boardId !== undefined && boardId !== article.board_id && !(boardId === 4 && article.is_notice))
    throw new ApiError(400, '', '게시판 정보와 게시글 정보가 일치하지 않습니다.');
  if (!DATE_TIME.test(article.registered_at) || !DATE_TIME.test(article.updated_at))
    throw new Error('Invalid notice dates');

  if (view === 'translation-source') {
    const { content, aiSummary } = await readSource(env, article);
    return Response.json(
      { id, board_id: article.board_id, content, ai_summary: aiSummary },
      { headers: { 'X-Koin-Source': 'd1' } },
    );
  }

  const filterArgs = boardId !== undefined && boardId !== 4 ? [boardId] : [];
  const [attachments, previous, next, { content, aiSummary }] = await Promise.all([
    env.DB.prepare('SELECT id,name,url,created_at,updated_at FROM notice_attachments WHERE article_id=? ORDER BY id')
      .bind(id)
      .all<Attachment>(),
    env.DB.prepare(neighborQuery(boardId, true))
      .bind(...filterArgs, article.registered_at, id)
      .first<{ id: number }>(),
    env.DB.prepare(neighborQuery(boardId, false))
      .bind(...filterArgs, article.registered_at, id)
      .first<{ id: number }>(),
    readSource(env, article),
  ]);
  if (!attachments.success) throw new Error('Notice attachments unavailable');

  let hit = article.hit;
  const ip = request.headers.get('CF-Connecting-IP')?.trim();
  if (ip) {
    const visitor = await sha256(ip);
    const claimed = await env.DB.prepare(`INSERT INTO notice_visits(article_id,visitor,expires_at) VALUES(?,?,?)
      ON CONFLICT(article_id,visitor) DO UPDATE SET expires_at=excluded.expires_at
      WHERE notice_visits.expires_at<=? RETURNING article_id`)
      .bind(id, visitor, now + VISIT_MS, now)
      .all<{ article_id: number }>();
    if (!claimed.success) throw new Error('Notice view unavailable');
    const current = claimed.results.length
      ? await env.DB.prepare('UPDATE notice_articles SET hit=hit+1 WHERE id=? RETURNING hit')
          .bind(id)
          .first<{ hit: number }>()
      : await env.DB.prepare('SELECT hit FROM notice_articles WHERE id=?').bind(id).first<{ hit: number }>();
    if (!current) throw new Error('Notice view unavailable');
    hit = current.hit;
  }

  const response = {
    id,
    board_id: article.board_id,
    title: article.title,
    content: view === 'v2' ? content : prependSummary(content, aiSummary.items),
    ...(view === 'v2' ? { ai_summary: aiSummary } : {}),
    author: article.author,
    hit: hit + article.portal_hit,
    url: article.url,
    attachments: attachments.results,
    prev_id: previous?.id ?? null,
    next_id: next?.id ?? null,
    registered_at: article.registered_at.slice(0, 10),
    updated_at: article.updated_at,
    translation_source_version: await sha256(JSON.stringify({ content })),
  };
  return Response.json(response, { headers: { 'X-Koin-Source': 'd1' } });
}

async function readSource(env: Bindings, article: NoticeRow) {
  const [content, summary] = await Promise.all([
    resolveContent(article.content, article.board_id, env.NOTICES),
    env.DB.prepare(`SELECT s.status,s.source_fingerprint,s.summary_json,a.items AS archive_items
      FROM (SELECT 1) LEFT JOIN notice_summaries s ON s.article_id=?
      LEFT JOIN notice_archive_summaries a ON a.article_id=?`)
      .bind(article.id, article.id)
      .first<SummaryRow>(),
  ]);
  const fingerprint =
    content !== null && summary?.summary_json && summary.source_fingerprint
      ? (await noticeSource(article.title, content)).fingerprint
      : null;
  const live =
    fingerprint !== null && summary?.status === 'SUCCESS' && summary.source_fingerprint === fingerprint
      ? parseItems(summary.summary_json)
      : [];
  const items = live.length ? live : parseItems(summary?.archive_items ?? null);
  const aiSummary = {
    status: items.length
      ? 'SUCCESS'
      : summary?.status === 'WAIT' || summary?.status === 'PROCESSING'
        ? 'PENDING'
        : 'UNAVAILABLE',
    items,
    translation_source_version: items.length ? await sha256(JSON.stringify({ items })) : null,
  };
  return { content, aiSummary };
}
