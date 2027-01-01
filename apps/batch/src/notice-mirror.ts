import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import type { Snapshot } from './delivery.ts';
import { detailUrl as jobUrl } from './job.ts';
import { detailUrl } from './portal.ts';

const file = z.object({ name: z.string(), url: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) });
const timestamp = z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
const count = z.int().nonnegative();
const canonical = z.strictObject({
  id: z.int().positive(),
  board_id: z.literal([5, 6, 7, 8, 9, 12, 13]),
  post: count,
  title: z.string(),
  author: z.string(),
  hit: count,
  portal_hit: count,
  registered_at: timestamp,
  updated_at: timestamp,
  is_notice: z.literal([0, 1]),
  is_deleted: z.literal([0, 1]),
  content: z.string().nullable(),
  url: z.string().nullable(),
  attachments: z.array(file),
});
const pageSchema = z.strictObject({
  base: count,
  revision: z.int().positive(),
  page: count,
  full: z.boolean(),
  final: z.boolean(),
  counts: z.record(z.enum(['5', '6', '7', '8', '9', '12', '13']), count),
  rows: z.array(canonical).max(250),
});
type Page = z.infer<typeof pageSchema>;
type Source = Omit<z.infer<typeof canonical>, 'id' | 'board_id' | 'post' | 'hit' | 'updated_at' | 'is_deleted'>;

// Canonical field and file order, independent of MySQL attachment row IDs and portal ordering.
function sourceJson({ title, author, portal_hit, registered_at, is_notice, content, url, attachments }: Source) {
  const files = attachments.map(({ name, url, sha256 }) => ({ name, url, sha256 }));
  files.sort((a, b) => a.sha256.localeCompare(b.sha256));
  return JSON.stringify({ title, author, portal_hit, registered_at, is_notice, content, url, attachments: files });
}

export async function writeSnapshot(db: D1Database, snapshot: Snapshot, created: { id: number; post: number }[]) {
  const { boardId, observedAt, articles, withdrawn } = snapshot;
  const identities = new Map(created.map(({ post, id }) => [post, id]));
  const rows = articles.map((article) => ({
    post: article.post,
    id: identities.get(article.post),
    source: sourceJson({
      title: article.title,
      author: article.author,
      portal_hit: article.hit,
      registered_at: article.registeredAt.replace('T', ' '),
      is_notice: boardId === 13 ? 0 : 1,
      content: `https://koin-notice-batch.bcsdlab.workers.dev/articles/content/board_${boardId}/${article.contentSha256}.txt`,
      url: boardId === 8 ? jobUrl(article.post) : detailUrl(boardId, article.post),
      attachments: article.attachments,
    }),
  }));
  // A missing listing row isn't a withdrawal. Only individually confirmed removals get a NULL source.
  const values = JSON.stringify([...rows, ...withdrawn.map((post) => ({ post }))]);
  await db
    .prepare(`INSERT INTO notice_crawl(board_id,post,observed_at,expected_id,source)
    SELECT ?1,value->>'post',?2,value->>'id',value->>'source' FROM json_each(?3) WHERE true
    ON CONFLICT(board_id,post) DO UPDATE SET observed_at=excluded.observed_at,
    expected_id=excluded.expected_id,source=excluded.source,verified_at=NULL
    WHERE excluded.observed_at>notice_crawl.observed_at`)
    .bind(boardId, observedAt, values)
    .run();
}

// Keep the last complete projection visible until a new import begins. Never serve a partial export.
async function applyPage(db: D1Database, page: Page) {
  const { base, revision, full, final, counts, rows } = page;
  const start = page.page === 0;
  const statements = [
    db
      .prepare(`UPDATE notice_sync SET ready=0, importing=?1,
    next_page=CASE WHEN (?2=0 AND ?1>max(revision,importing) AND ((?3=1 AND ?4=0) OR (?3=0 AND ?4=revision AND revision>0 AND importing=0)))
      OR (?2>0 AND importing=?1 AND next_page=?2 AND ?4=CASE WHEN ?3=1 THEN 0 ELSE revision END)
      THEN ?2+1 ELSE -1 END WHERE id=1`)
      .bind(revision, page.page, Number(full), base),
  ];
  if (start && full) statements.push(db.prepare('DELETE FROM notice_articles'));
  if (rows.length) {
    const input = JSON.stringify(
      rows.map((r) => ({
        id: r.id,
        board: r.board_id,
        post: r.post,
        hit: r.hit,
        updated: r.updated_at,
        deleted: r.is_deleted,
        source: sourceJson(r),
      })),
    );
    // For matching portal posts the data comes from the Worker's capture. MySQL supplies identity,
    // moderation, local hits and timestamps. The archive and operator notices have no portal capture.
    statements.push(
      db
        .prepare(`WITH incoming AS (
      SELECT value->>'id' id,value->>'board' board,value->>'post' post,value->>'hit' hit,
        value->>'updated' updated,value->>'deleted' deleted,value->>'source' original FROM json_each(?1)
    ), merged AS (
      SELECT i.*,coalesce(c.source,i.original) src FROM incoming i LEFT JOIN notice_crawl c
        ON c.board_id=i.board AND c.post=i.post AND c.verified_at IS NULL AND i.deleted=0
    ) INSERT INTO notice_articles(id,board_id,post,title,author,hit,portal_hit,registered_at,updated_at,
      is_deleted,is_notice,content,url,attachments,revision)
      SELECT id,board,post,src->>'title',src->>'author',hit,src->>'portal_hit',src->>'registered_at',updated,
        deleted,src->>'is_notice',src->>'content',src->>'url',src->>'attachments',?2 FROM merged WHERE true
      ON CONFLICT(id) DO UPDATE SET board_id=excluded.board_id,post=excluded.post,title=excluded.title,
        author=excluded.author,hit=excluded.hit,portal_hit=excluded.portal_hit,registered_at=excluded.registered_at,
        updated_at=excluded.updated_at,is_deleted=excluded.is_deleted,is_notice=excluded.is_notice,
        content=excluded.content,url=excluded.url,attachments=excluded.attachments,revision=excluded.revision`)
        .bind(input, revision),
    );
    // Never restore a moderated article, even when it is still visible on the portal.
    statements.push(
      db
        .prepare(`UPDATE notice_crawl AS c SET verified_at=?1 FROM json_each(?2) j
      WHERE c.verified_at IS NULL AND c.board_id=j.value->>'board' AND c.post=j.value->>'post'
        AND (c.expected_id IS NULL OR c.expected_id=j.value->>'id')
        AND (j.value->>'deleted'=1 OR c.source=j.value->>'source')`)
        .bind(revision, input),
    );
  }
  if (final) {
    statements.push(
      db
        .prepare(`INSERT OR REPLACE INTO notice_counts(board_id,total)
      SELECT CAST(b.key AS INTEGER),(SELECT count(*) FROM notice_articles a WHERE a.is_deleted=0 AND a.board_id=CAST(b.key AS INTEGER))
      FROM json_each(?1) b UNION ALL SELECT 4,count(*) FROM notice_articles WHERE is_deleted=0 AND is_notice=1`)
        .bind(JSON.stringify(counts)),
    );
    statements.push(
      db
        .prepare(`UPDATE notice_sync SET importing=0,next_page=0,revision=?1,synced_at=?1,
      ready=NOT EXISTS(SELECT 1 FROM notice_crawl WHERE verified_at IS NULL)
        AND NOT EXISTS(SELECT 1 FROM json_each(?2) b JOIN notice_counts n ON n.board_id=CAST(b.key AS INTEGER)
          WHERE b.value<>n.total) WHERE id=1 RETURNING ready`)
        .bind(revision, JSON.stringify(counts)),
    );
  }
  const result = await db.batch<{ ready: number }>(statements);
  return !final || result.at(-1)?.results[0]?.ready === 1;
}

export async function receiveParity(request: Request, env: Env): Promise<Response> {
  const db = env.DB;
  if (
    env.MODE !== 'production' ||
    !db ||
    request.method !== 'POST' ||
    !env.NOTICE_BATCH_TOKEN ||
    env.NOTICE_BATCH_TOKEN.length < 32
  )
    return new Response(null, { status: 404 });
  const expected = Buffer.from(`Bearer ${env.NOTICE_BATCH_TOKEN}`);
  const actual = Buffer.from(request.headers.get('Authorization') ?? '');
  if (actual.length !== expected.length || !timingSafeEqual(actual, expected))
    return new Response(null, { status: 401 });
  const size = Number(request.headers.get('Content-Length'));
  if (
    !size ||
    size > 1_000_000 ||
    request.headers.has('Content-Encoding') ||
    request.headers.get('Content-Type') !== 'application/json'
  )
    return new Response(null, { status: 400 });
  const body: unknown = await request.json().catch(() => null);
  if (z.strictObject({ probe: z.literal(true) }).safeParse(body).success) {
    const posts = await db
      .prepare('SELECT board_id,post FROM notice_crawl WHERE verified_at IS NULL ORDER BY board_id,post LIMIT 700')
      .all();
    return Response.json({ posts: posts.results }, { headers: { 'Cache-Control': 'no-store' } });
  }
  const payload = pageSchema.safeParse(body);
  if (!payload.success || Math.abs(Date.now() - payload.data.revision) > 600_000)
    return new Response(null, { status: 400 });
  try {
    const ready = await applyPage(db, payload.data);
    return Response.json({ accepted: true, ready });
  } catch (error) {
    if (error instanceof Error && error.message.includes('notice_page_sequence'))
      return new Response(null, { status: 409 });
    throw error;
  }
}
