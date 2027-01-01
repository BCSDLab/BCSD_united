import { z } from 'zod';
import { commitNotices, noticeCandidates } from './notice-owner.ts';
import { Rejected, requireSuccess, type Article } from './source.ts';

const id = z.int().positive().max(2147483647);
const candidates = z.strictObject({ posts: z.array(id).max(60) });
const receipt = z.strictObject({
  boardId: id,
  accepted: z.int().nonnegative(),
  withdrawn: z.int().nonnegative(),
  created: z.array(z.strictObject({ post: id, id })).max(100),
});

export type Snapshot = { boardId: number; observedAt: number; articles: Article[]; withdrawn: number[] };
export type Receipt = {
  boardId: number;
  accepted: number;
  withdrawn: number;
  created: { post: number; id: number }[];
};

async function post(env: Env, action: 'snapshot' | 'candidates' | 'keywords', body: unknown): Promise<unknown> {
  const token = env.NOTICE_INGEST_TOKEN;
  if (!token || !/^[a-f0-9]{64}$/.test(token) || env.MODE !== (action === 'keywords' ? 'production' : 'stage')) {
    throw new Rejected('Ingestion is disabled');
  }
  const origin = env.MODE === 'stage' ? 'https://api.stage.koreatech.in' : 'https://api.koreatech.in';
  const response = await fetch(`${origin}/internal/notice-batch/${action}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', 'X-Koin-Service-Token': token },
    redirect: 'manual',
    signal: AbortSignal.timeout(30_000),
    body: JSON.stringify(body),
  });
  await requireSuccess(response, action);
  if (!response.headers.get('content-type')?.startsWith('application/json')) throw new Rejected('Missing JSON receipt');
  return response.json();
}

export async function findCandidates(
  env: Env,
  boardId: number,
  posts: number[],
  observedAt = Date.now(),
): Promise<number[]> {
  if (env.MODE === 'production') return noticeCandidates(productionDb(env), boardId, posts, observedAt);
  const result = candidates.safeParse(await post(env, 'candidates', { boardId, posts }));
  if (
    !result.success ||
    result.data.posts.some((p) => posts.includes(p)) ||
    new Set(result.data.posts).size !== result.data.posts.length
  ) {
    throw new Rejected('Invalid withdrawal candidates');
  }
  return result.data.posts;
}

export async function commitBoard(env: Env, snapshot: Snapshot): Promise<Receipt> {
  if (env.MODE === 'production') return commitNotices(productionDb(env), snapshot);
  const result = receipt.safeParse(await post(env, 'snapshot', snapshot));
  if (
    !result.success ||
    result.data.boardId !== snapshot.boardId ||
    result.data.accepted !== snapshot.articles.length ||
    result.data.withdrawn > snapshot.withdrawn.length
  )
    throw new Rejected('Incomplete board receipt');
  const { created } = result.data;
  if (
    new Set(created.map((row) => row.post)).size !== created.length ||
    new Set(created.map((row) => row.id)).size !== created.length ||
    created.some((row) => !snapshot.articles.some((article) => article.post === row.post))
  ) {
    throw new Rejected('Invalid new article identities');
  }
  return result.data;
}

function productionDb(env: Env): D1Database {
  if (env.MODE !== 'production' || !env.DB) throw new Rejected('Missing production notice database');
  return env.DB;
}

type KeywordArticle = { id: number; boardId: number; title: string };

export async function sendKeywords(env: Env, articles: KeywordArticle[]) {
  const result = await post(env, 'keywords', { articles });
  if (!z.strictObject({ accepted: z.literal(true) }).safeParse(result))
    throw new Error('Unacknowledged keyword delivery');
}

// The database transaction, not the Workflow checkpoint, owns the pending set.
// If the acknowledgement is lost Java deduplicates by article ID.
export async function flushKeywords(env: Env) {
  const db = productionDb(env);
  const { results } = await db
    .prepare(`SELECT a.id,a.board_id boardId,a.title FROM notice_keyword_outbox o
    JOIN notice_articles a ON a.id=o.article_id WHERE o.delivered_at IS NULL AND a.is_deleted=0
    ORDER BY o.created_at,o.article_id LIMIT 100`)
    .all<KeywordArticle>();
  if (!results.length) return 0;
  await sendKeywords(env, results);
  await db
    .prepare(`UPDATE notice_keyword_outbox SET delivered_at=? WHERE delivered_at IS NULL
    AND article_id IN (SELECT value FROM json_each(?))`)
    .bind(Date.now(), JSON.stringify(results.map((row) => row.id)))
    .run();
  return results.length;
}

export async function enqueueCreated(
  env: Env,
  snapshot: Snapshot,
  created: { id: number; post: number }[],
): Promise<void> {
  const { boardId, observedAt, articles } = snapshot;
  const notices = created.map(({ id, post }) => {
    const article = articles.find((row) => row.post === post);
    if (!article) throw new Rejected('Unknown committed post');
    return { id, boardId, title: article.title, registeredAt: article.registeredAt.slice(0, 10) };
  });
  await sendReport(env, 'ingest', { observedAt, notices });
}

async function sendReport(env: Env, action: 'batch' | 'ingest', data: object): Promise<void> {
  if (env.MODE !== 'production' || !env.SUMMARY || !env.NOTICE_BATCH_TOKEN || env.NOTICE_BATCH_TOKEN.length < 32) {
    throw new Rejected('No publication binding');
  }
  const response = await env.SUMMARY.fetch(`https://koin-notice-summary.bcsdlab.workers.dev/${action}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.NOTICE_BATCH_TOKEN}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(data),
    redirect: 'manual',
    signal: AbortSignal.timeout(15_000),
  });
  await requireSuccess(response, 'summary');
  if (!z.strictObject({ accepted: z.literal(true) }).safeParse(await response.json()).success)
    throw new Rejected('Unacknowledged collection');
}

const day = (time: number): string => new Date(time + 9 * 3600_000).toISOString().slice(0, 10);

export async function publish(
  env: Env,
  snapshots: Snapshot[],
  finishedAt: number,
): Promise<{ date: string; finishedAt: number; views: number }> {
  const date = day(finishedAt);
  if (
    snapshots.length !== 3 ||
    ![5, 6, 7].every((board) =>
      snapshots.some(
        (s) =>
          s.boardId === board &&
          s.articles.length &&
          day(s.observedAt) === date &&
          finishedAt - s.observedAt <= 3600_000 &&
          s.observedAt <= finishedAt,
      ),
    )
  ) {
    throw new Rejected('Incomplete or stale collection');
  }
  const views = snapshots.flatMap(({ boardId, articles }) =>
    articles
      .filter((article) => article.registeredAt.slice(0, 10) === date)
      .map(({ post, title, hit }) => ({ boardId, post, title, hit })),
  );
  await sendReport(env, 'batch', { date, finishedAt, views });
  return { date, finishedAt, views: views.length };
}
