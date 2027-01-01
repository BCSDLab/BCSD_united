import { captureError } from '@koin/telemetry/runtime';
import { ApiError } from '@api/errors';
import { fetchOrigin } from '@api/koin-db/origin';
import type { Bindings } from '@api/runtime';

const schoolBoards = new Set([5, 6, 7, 8, 9, 12, 13]);
const feedBoards = new Set([4, ...schoolBoards]);
const sourceHeader = { 'X-Koin-Source': 'd1' };
const unavailable = () => new ApiError(503, 'NOTICE_FEED_UNAVAILABLE', '게시글을 불러올 수 없습니다.');

// The community export contains only active articles. Board 14 remains entirely in Java.
const feed = `
  SELECT id, board_id, title, author, hit + portal_hit AS hit, registered_at, updated_at, is_notice
  FROM notice_articles WHERE is_deleted = 0
  UNION ALL
  SELECT id, board_id, title, author, hit, registered_at, updated_at, 0 AS is_notice
  FROM notice_community`;
const hotFeed = `
  SELECT id, board_id, title, author, hit + portal_hit AS hit, registered_at, updated_at
  FROM notice_articles WHERE is_deleted = 0
  UNION ALL
  SELECT id, board_id, title, author, hit, registered_at, updated_at
  FROM notice_community`;

type ArticleRow = {
  id: number;
  board_id: number;
  title: string;
  author: string | null;
  hit: number;
  registered_at: string;
  updated_at: string;
};
type PageParameters = { boardId: number | null; page: number; limit: number; query: string | null };

function parameters(url: URL, search: boolean): PageParameters | null {
  const keys = search ? ['query', 'boardId', 'page', 'limit'] : ['boardId', 'page', 'limit'];
  if ([...url.searchParams.keys()].some((key) => !keys.includes(key) || url.searchParams.getAll(key).length !== 1))
    return null;
  const board = url.searchParams.get('boardId');
  if (board !== null && (!/^\d+$/.test(board) || !feedBoards.has(Number(board)))) return null;
  const page = url.searchParams.get('page');
  const limit = url.searchParams.get('limit');
  if (page !== null && !/^-?\d+$/.test(page)) return null;
  if (limit !== null && !/^-?\d+$/.test(limit)) return null;
  const requestedPage = page === null ? 1 : Number(page);
  const requestedLimit = limit === null ? 10 : Number(limit);
  if (
    !Number.isSafeInteger(requestedPage) ||
    !Number.isSafeInteger(requestedLimit) ||
    requestedPage > 2_147_483_647 ||
    requestedLimit > 2_147_483_647
  )
    return null;
  const query = url.searchParams.get('query');
  if (search && query === null) return null;
  if (search && query!.length >= 100) throw new ApiError(400, 'INVALID_REQUEST', '검색어의 최대 길이를 초과했습니다.');
  return {
    boardId: board === null ? null : Number(board),
    page: Math.max(1, requestedPage),
    limit: Math.min(50, Math.max(1, requestedLimit)),
    query,
  };
}

/** MySQL ngram(2) boolean searches tokenize whitespace-separated words and OR the words.
 * Each word of at least two characters is a contiguous phrase; the trailing '*' also
 * allows a single-character prefix of an indexed bigram. LIKE wildcards are literal text.
 */
function titleSearch(query: string): { sql: string; args: string[] } {
  const words = query.trim().split(/\s+/u).filter(Boolean);
  if (words.length === 0) return { sql: '0', args: [] };
  return {
    sql: `(${words.map(() => "title LIKE ? ESCAPE '\\'").join(' OR ')})`,
    args: words.map((word) => `%${word.replace(/[\\%_]/g, '\\$&')}%`),
  };
}

function article(row: ArticleRow) {
  return {
    id: row.id,
    board_id: row.board_id,
    title: row.title,
    author: row.author,
    hit: row.hit,
    registered_at: row.registered_at.slice(0, 10),
    updated_at: row.updated_at,
    is_reported: false,
  };
}

function validRows(rows: unknown): rows is ArticleRow[] {
  return (
    Array.isArray(rows) &&
    rows.every(
      (row: ArticleRow) =>
        Number.isSafeInteger(row.id) &&
        Number.isSafeInteger(row.board_id) &&
        typeof row.title === 'string' &&
        (typeof row.author === 'string' || row.author === null) &&
        Number.isSafeInteger(row.hit) &&
        row.hit >= 0 &&
        /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(row.registered_at) &&
        /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/.test(row.updated_at),
    )
  );
}

async function pageResponse(db: D1Database, input: PageParameters, search: boolean): Promise<Response> {
  const board = input.boardId;
  const source =
    board === null
      ? `(${feed})`
      : `(SELECT id, board_id, title, author, hit + portal_hit AS hit, registered_at, updated_at
        FROM notice_articles WHERE is_deleted = 0 AND ${board === 4 ? 'is_notice = 1' : 'board_id = ?'})`;
  const boardArgs = board !== null && board !== 4 ? [board] : [];
  const title = search ? titleSearch(input.query!) : null;
  const where = title ? ` WHERE ${title.sql}` : '';
  const args = [...boardArgs, ...(title?.args ?? [])];
  const countExpression = search
    ? `SELECT COUNT(*) FROM ${source} AS a${where}`
    : board === null
      ? `(SELECT COALESCE(SUM(total), 0) FROM notice_counts WHERE board_id IN (5,6,7,8,9,12,13))
        + (SELECT COUNT(*) FROM notice_community)`
      : 'SELECT total FROM notice_counts WHERE board_id = ?';
  const countArgs = search ? args : board === null ? [] : [board];
  const offset = search ? '?' : `MIN(?, MAX(0, (((${countExpression}) + ? - 1) / ?) - 1)) * ?`;
  const [countResult, articlesResult] = await db.batch<Record<string, unknown>>([
    db.prepare(`SELECT (${countExpression}) AS total`).bind(...countArgs),
    db
      .prepare(`SELECT id, board_id, title, author, hit, registered_at, updated_at
      FROM ${source} AS a${where} ORDER BY registered_at DESC, id DESC LIMIT ? OFFSET ${offset}`)
      .bind(
        ...args,
        input.limit,
        ...(search
          ? [(input.page - 1) * input.limit]
          : [input.page - 1, ...countArgs, input.limit, input.limit, input.limit]),
      ),
  ]);
  const total = countResult?.results?.[0]?.total;
  const rows = articlesResult?.results;
  if (!countResult?.success || !articlesResult?.success || !Number.isSafeInteger(total) || !validRows(rows))
    throw unavailable();
  const totalPage = Math.ceil(Number(total) / input.limit);
  // Java clamps listing pages (but not search pages). Clamp against this feed's actual count.
  const currentPage = search ? input.page : Math.min(input.page, Math.max(1, totalPage));
  return Response.json(
    {
      articles: rows.map(article),
      total_count: total,
      current_count: rows.length,
      total_page: totalPage,
      current_page: currentPage,
    },
    { headers: sourceHeader },
  );
}

function cutoff(now: number): string {
  // Java's LocalDate.now(clock).minusDays(30) uses the service's Korea date.
  return `${new Date(now + 9 * 60 * 60 * 1000 - 30 * 24 * 60 * 60 * 1000).toISOString().slice(0, 10)} 00:00:00`;
}

async function hotResponse(db: D1Database, now: number): Promise<Response> {
  const recent = cutoff(now);
  const [ranked, fallback] = await db.batch<Record<string, unknown>>([
    db
      .prepare(`SELECT a.id, a.board_id, a.title, a.author, a.hit, a.registered_at, a.updated_at
      FROM notice_hot_rank AS r JOIN (${hotFeed}) AS a ON a.id = r.article_id
      WHERE a.registered_at > ? ORDER BY r.rank LIMIT 10`)
      .bind(recent),
    db
      .prepare(`SELECT id, board_id, title, author, hit, registered_at, updated_at
      FROM (${hotFeed}) AS a WHERE registered_at > ?
      ORDER BY hit DESC, id DESC LIMIT 20`)
      .bind(recent),
  ]);
  if (!ranked?.success || !fallback?.success || !validRows(ranked.results) || !validRows(fallback.results))
    throw unavailable();
  const seen = new Set<number>();
  const result: ArticleRow[] = [];
  for (const row of [...ranked.results, ...fallback.results]) {
    if (seen.has(row.id)) continue;
    seen.add(row.id);
    result.push({
      id: row.id,
      board_id: row.board_id,
      title: row.title,
      author: row.author,
      hit: row.hit,
      registered_at: row.registered_at.slice(0, 10),
      updated_at: row.updated_at,
    });
    if (result.length === 10) break;
  }
  return Response.json(result, { headers: sourceHeader });
}

/** Preserve Java's IP-weighted keyword ranking through the original search (limited to
 * one discarded MySQL result), without returning a stale Java search page.
 */
async function trackSearch(request: Request, env: Bindings): Promise<void> {
  const target = new URL(request.url);
  target.searchParams.set('limit', '1');
  let response: Response;
  try {
    response = await fetchOrigin(new Request(target, request), env);
  } catch {
    throw new ApiError(502, 'KOIN_UPSTREAM_UNAVAILABLE', 'API 연결에 실패했습니다.');
  }
  if (!response.ok) throw new ApiError(502, 'KOIN_UPSTREAM_UNAVAILABLE', 'API 연결에 실패했습니다.');
  await response.body?.cancel();
}

/** Called only after the owner=d1 gate; do not fall back to stale MySQL on D1 errors. */
export async function readNoticeFeed(request: Request, env: Bindings, url: URL, now: number): Promise<Response | null> {
  if (request.method !== 'GET') return null;
  if (url.pathname === '/articles/hot') {
    try {
      return await hotResponse(env.DB, now);
    } catch (error) {
      if (error instanceof ApiError) throw error;
      throw unavailable();
    }
  }
  if (url.pathname !== '/articles' && url.pathname !== '/articles/search') return null;
  const search = url.pathname === '/articles/search';
  const input = parameters(url, search);
  if (!input) return null;
  try {
    const response = await pageResponse(env.DB, input, search);
    if (search) {
      try {
        await trackSearch(request, env);
      } catch (error) {
        captureError(error);
      }
    }
    return response;
  } catch (error) {
    if (error instanceof ApiError) throw error;
    throw unavailable();
  }
}

/** Run at the Java scheduler's 06:00 KST cadence, after the community export is ready.
 * `hit` here means the displayed cumulative total: school hit + portal_hit, or
 * community hit. A portal crawl changing portal_hit also contributes to the delta,
 * as it did in Java's Article.getTotalHit() snapshot comparison.
 */
export async function refreshNoticeHot(db: D1Database, now: number): Promise<void> {
  const recent = cutoff(now);
  await db.batch([
    db.prepare('DELETE FROM notice_hot_rank'),
    db
      .prepare(`INSERT INTO notice_hot_rank(rank, article_id)
      SELECT row_number() OVER (ORDER BY a.hit - COALESCE(b.hit, 0) DESC, a.id ASC), a.id
      FROM (${hotFeed}) AS a LEFT JOIN notice_hot_baseline AS b ON b.article_id = a.id
      WHERE a.registered_at > ? AND a.hit > COALESCE(b.hit, 0)
      ORDER BY a.hit - COALESCE(b.hit, 0) DESC, a.id ASC LIMIT 10`)
      .bind(recent),
    db.prepare('DELETE FROM notice_hot_baseline'),
    db
      .prepare(`INSERT INTO notice_hot_baseline(article_id, hit)
      SELECT id, hit FROM (${hotFeed}) AS a WHERE registered_at > ?`)
      .bind(recent),
  ]);
}
