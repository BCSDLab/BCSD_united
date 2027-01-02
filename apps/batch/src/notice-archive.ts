import { timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { sendKeywords } from './delivery.ts';

const id = z.int().positive().lt(1_000_000_000);
const timestamp = z.string().regex(/^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/);
const archive = z.discriminatedUnion('kind', [
  z.strictObject({ kind: z.literal('probe') }),
  z.strictObject({
    kind: z.literal('files'),
    rows: z
      .array(z.tuple([id, id, z.string().regex(/^[a-f0-9]{64}$/), timestamp, timestamp]))
      .min(1)
      .max(500),
  }),
  z.strictObject({
    kind: z.literal('summaries'),
    rows: z
      .array(
        z.tuple([
          id,
          z
            .array(z.strictObject({ icon: z.string().min(1).max(8), text: z.string().min(1).max(220) }))
            .min(1)
            .max(3),
        ]),
      )
      .min(1)
      .max(500),
  }),
  z.strictObject({
    kind: z.literal('hits'),
    rows: z
      .array(z.tuple([id, z.int().nonnegative(), timestamp]))
      .min(1)
      .max(500),
  }),
]);

// The importer can supply only missing legacy metadata. Names, URLs and article identities
// come from the verified snapshot. Each write rechecks ownership inside the statement.
export async function receiveArchive(request: Request, env: Env): Promise<Response> {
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
    !(size > 0 && size <= 1_000_000) ||
    request.headers.has('Content-Encoding') ||
    request.headers.get('Content-Type') !== 'application/json'
  )
    return new Response(null, { status: 400 });
  if ((await db.prepare('SELECT owner FROM notice_sync WHERE id=1').first('owner')) !== 'mysql')
    return new Response(null, { status: 409 });
  const data = archive.safeParse(await request.json().catch(() => null));
  if (!data.success) return new Response(null, { status: 400 });
  if (data.data.kind === 'probe') {
    await sendKeywords(env, []);
    return Response.json({ accepted: true });
  }
  const { kind, rows } = data.data;
  const query = {
    files: `INSERT INTO notice_attachments(id,article_id,sha256,name,url,created_at,updated_at)
      SELECT j.value->>0,a.id,j.value->>2,f.value->>'name',f.value->>'url',j.value->>3,j.value->>4
      FROM json_each(?) j JOIN notice_articles a ON a.id=j.value->>1 JOIN json_each(a.attachments) f ON f.value->>'sha256'=j.value->>2
      WHERE (SELECT owner FROM notice_sync WHERE id=1)='mysql'
      ON CONFLICT(id) DO UPDATE SET updated_at=excluded.updated_at WHERE article_id=excluded.article_id AND sha256=excluded.sha256`,
    summaries: `INSERT INTO notice_archive_summaries(article_id,items) SELECT a.id,j.value->>1 FROM json_each(?) j
      JOIN notice_articles a ON a.id=j.value->>0 WHERE (SELECT owner FROM notice_sync WHERE id=1)='mysql'
      ON CONFLICT(article_id) DO UPDATE SET items=excluded.items`,
    hits: `UPDATE notice_articles SET hit=j.value->>1,updated_at=j.value->>2 FROM json_each(?) j
      WHERE notice_articles.id=j.value->>0 AND (SELECT owner FROM notice_sync WHERE id=1)='mysql'`,
  }[kind];
  const result = await db.prepare(query).bind(JSON.stringify(rows)).run();
  if (result.meta.changes !== rows.length)
    return Response.json({ accepted: false, matched: result.meta.changes }, { status: 409 });
  return Response.json({ accepted: true });
}
