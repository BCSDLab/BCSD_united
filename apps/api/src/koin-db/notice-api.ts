import { captureError } from '@koin/telemetry/runtime';
import { z } from 'zod';
import { ApiError, errorResponse } from '@api/errors';
import { readNoticeDetail } from './notice-detail';
import { readNoticeFeed, refreshNoticeHot } from './notice-feed';
import { javaInteger } from './spring';
import { fetchOrigin } from './origin';
import type { Bindings } from '@api/runtime';

const detail = /^\/(?:v2\/)?articles\/(\d+)$/;
const comments = /^\/articles\/(\d+)\/comments$/;
const translations = /^\/v2\/articles\/(\d+)\/(?:ai-summary\/)?translations$/;
const feedPaths: Record<string, true> = { '/articles': true, '/articles/search': true, '/articles/hot': true };
const javaBoards = new Set([1, 2, 3, 10, 14]);
const headers = { 'X-Koin-Source': 'd1' };

async function busNotice(db: D1Database) {
  const row = await db
    .prepare(`WITH latest AS (SELECT id,title,registered_at FROM notice_articles
    WHERE is_notice=1 AND is_deleted=0 AND (title LIKE '%통학버스%' OR title LIKE '%등교버스%' OR title LIKE '%셔틀버스%' OR title LIKE '%하교버스%')
    ORDER BY registered_at DESC,id DESC LIMIT 5)
    SELECT id,title FROM latest ORDER BY substr(registered_at,1,10) DESC,
      (instr(title,'사과')>0)-(instr(title,'긴급')>0), registered_at DESC,id DESC LIMIT 1`)
    .first();
  return row ? Response.json(row, { headers }) : new Response(null, { headers });
}

/** Only Java-owned boards and side effects may reach the origin once the D1 fence closes. */
export async function handleNotice(request: Request, env: Bindings, url: URL): Promise<Response | null> {
  const path = url.pathname;
  const get = request.method === 'GET' || request.method === 'HEAD';
  const article = get ? detail.exec(path) : null;
  const sourceOnly =
    article !== null && path.startsWith('/v2/') && url.searchParams.get('view') === 'translation-source';
  const related = get ? comments.exec(path) : request.method === 'POST' ? translations.exec(path) : null;
  const ingest = path === '/internal/notice-batch/snapshot' || path === '/internal/notice-batch/candidates';
  if (!article && !related && !ingest && !(get && (Object.hasOwn(feedPaths, path) || path === '/bus/notice')))
    return null;
  try {
    const state = await env.DB.prepare('SELECT owner,ready FROM notice_sync WHERE id=1').first<{
      owner: string;
      ready: number;
    }>();
    if (state?.owner === 'mysql' && !sourceOnly) return null;
    if (state?.owner !== 'd1' || state.ready !== 1) throw new Error('Missing authoritative notice database');
    if (ingest) return new Response(null, { status: 410 });
    // nginx overwrites the visitor header. Direct workers.dev requests must not select their IP.
    const visitor = request.headers.get('X-Koin-Notice-Visitor');
    if (
      get &&
      visitor &&
      request.headers.get('CF-Connecting-IP') === env.KOIN_NOTICE_PROXY_IP &&
      env.KOIN_NOTICE_PROXY_IP
    ) {
      request = new Request(request);
      request.headers.set('CF-Connecting-IP', visitor);
    }
    if (path === '/bus/notice') return await busNotice(env.DB);
    if (related) {
      const id = javaInteger(related[1]!);
      const found = await env.DB.prepare('SELECT is_deleted FROM notice_articles WHERE id=?')
        .bind(id)
        .first<{ is_deleted: number }>();
      if (found?.is_deleted || (!found && id >= 1_000_000_000))
        throw new ApiError(404, '', '게시글이 존재하지 않습니다.');
      // The comments API is read-only. A D1-only ID has no legacy comment thread.
      if (get && id >= 1_000_000_000) return Response.json([], { headers });
      return null;
    }
    const board = url.searchParams.get('boardId');
    const boardId = board ? javaInteger(board) : undefined;
    if (article)
      return await readNoticeDetail(
        request,
        env,
        javaInteger(article[1]!),
        boardId,
        sourceOnly ? 'translation-source' : path.startsWith('/v2/') ? 'v2' : 'v1',
        Date.now(),
      );
    if (path !== '/articles/hot' && boardId !== undefined && javaBoards.has(boardId)) return null;
    // Normalize Spring aliases and ignore tracking parameters rather than falling through to stale data.
    const canonical = new URL(path, url);
    if (boardId !== undefined) canonical.searchParams.set('boardId', String(boardId));
    for (const key of ['limit', 'page']) {
      const value = url.searchParams.get(key);
      if (value) canonical.searchParams.set(key, String(javaInteger(value)));
    }
    if (path === '/articles/search' && url.searchParams.has('query'))
      canonical.searchParams.set('query', url.searchParams.getAll('query').join(','));
    const response = await readNoticeFeed(
      request.method === 'HEAD' ? new Request(url, { headers: request.headers }) : request,
      env,
      canonical,
      Date.now(),
    );
    if (!response) throw new ApiError(400, 'ILLEGAL_ARGUMENT', '잘못된 게시글 요청입니다.');
    return response;
  } catch (error) {
    if (error instanceof ApiError) return errorResponse(error);
    captureError(error);
    return errorResponse(new ApiError(503, 'NOTICE_UNAVAILABLE', '공지를 불러올 수 없습니다.'));
  }
}

const pageSchema = z.object({
  total_count: z.int().nonnegative(),
  current_page: z.int().positive(),
  articles: z
    .array(
      z.object({
        id: z.int().positive().lt(1_000_000_000),
        board_id: z.int(),
        title: z.string(),
        author: z.string().nullable(),
        hit: z.int().nonnegative(),
        registered_at: z.iso.date(),
        updated_at: z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/),
      }),
    )
    .max(50),
});

// Only non-crawled boards live in Java. Their public metadata participates in the combined feed.
async function javaBoard(env: Bindings, board: number) {
  const rows = [];
  for (let page = 1; ; page++) {
    const response = await fetchOrigin(
      new Request(`https://api.koreatech.in/articles?boardId=${board}&page=${page}&limit=50`, {
        signal: AbortSignal.timeout(8000),
      }),
      env,
    );
    if (!response.ok) throw new Error(`Community board ${board}: ${response.status}`);
    const data = pageSchema.parse(await response.json());
    if (data.current_page !== page || data.articles.some((row) => row.board_id !== board))
      throw new Error('Unexpected community page');
    rows.push(...data.articles);
    if (rows.length === data.total_count && new Set(rows.map((row) => row.id)).size === rows.length) return rows;
    if (!data.articles.length || rows.length >= data.total_count) throw new Error('Incomplete community snapshot');
  }
}

export async function maintainNotices(env: Bindings, now: number) {
  if (env.ENVIRONMENT !== 'production' || env.KOIN_NOTICE_READS !== 'true') return;
  const db = env.DB;
  const minute = Math.floor(now / 60_000);
  if (minute % 60 === 0) {
    await db.prepare('DELETE FROM notice_visits WHERE expires_at<=?').bind(now).run();
    if (minute % 1440 === 1260) await refreshNoticeHot(db, now);
  }
  const statements: D1PreparedStatement[] = [];
  if (minute % 60 === 0 || !(await db.prepare('SELECT 1 FROM notice_community LIMIT 1').first())) {
    const rows = (await Promise.all([1, 2, 3, 10].map((id) => javaBoard(env, id)))).flat();
    statements.push(
      db.prepare('DELETE FROM notice_community'),
      db
        .prepare(`INSERT INTO notice_community
      SELECT value->>'id',value->>'board_id',value->>'title',value->>'author',value->>'hit',
      (value->>'registered_at')||' 00:00:00',value->>'updated_at' FROM json_each(?)`)
        .bind(JSON.stringify(rows)),
    );
  }
  if ((await db.prepare('SELECT owner FROM notice_sync WHERE id=1').first('owner')) === 'd1') {
    const rows = JSON.stringify(await javaBoard(env, 9));
    statements.push(
      db
        .prepare(`UPDATE notice_articles SET is_deleted=1 WHERE board_id=9 AND is_deleted=0
      AND id NOT IN (SELECT value->>'id' FROM json_each(?))`)
        .bind(rows),
      db
        .prepare(`INSERT INTO notice_articles
      (id,board_id,post,title,author,hit,portal_hit,registered_at,updated_at,is_deleted,is_notice,content,url,attachments,revision)
      SELECT value->>'id',9,0,value->>'title','BCSD Lab',value->>'hit',0,(value->>'registered_at')||' 00:00:00',
      value->>'updated_at',0,1,NULL,NULL,'[]',? FROM json_each(?) WHERE true
      ON CONFLICT(id) DO UPDATE SET title=excluded.title,updated_at=excluded.updated_at,hit=excluded.hit,is_deleted=0,revision=excluded.revision
      WHERE board_id=9 AND (is_deleted=1 OR updated_at<>excluded.updated_at OR title<>excluded.title OR hit<>excluded.hit)`)
        .bind(now, rows),
    );
  }
  if (statements.length) await db.batch(statements);
}
