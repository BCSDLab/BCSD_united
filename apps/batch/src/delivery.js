import { z } from 'zod';
import { Rejected, requireSuccess } from './source.js';

const id = z.int().positive().max(2147483647);
const candidates = z.strictObject({ posts: z.array(id).max(60) });
const receipt = z.strictObject({
  boardId: id,
  accepted: id,
  withdrawn: z.int().nonnegative(),
  created: z.array(z.strictObject({ post: id, id })).max(100),
});

/** @typedef {Omit<Awaited<ReturnType<typeof import('./source.js').article>>, 'attachments'> & {attachments: Awaited<ReturnType<typeof import('./source.js').attachment>>[]}} Article */
/** @typedef {{boardId:number, observedAt:number, articles:Article[], withdrawn:number[]}} Snapshot */

/** @param {Env} env @param {'snapshot'|'candidates'} action @param {Snapshot|{boardId:number,posts:number[]}} body */
async function post(env, action, body) {
  const token = env.NOTICE_INGEST_TOKEN;
  if (!token || !/^[a-f0-9]{64}$/.test(token) || !['stage', 'production'].includes(env.MODE)) {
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

/** @param {Env} env @param {number} boardId @param {number[]} posts */
export async function findCandidates(env, boardId, posts) {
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

/** @param {Env} env @param {Snapshot} snapshot */
export async function commitBoard(env, snapshot) {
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

/** @param {Env} env @param {Snapshot} snapshot @param {{id:number,post:number}[]} created */
export async function enqueueCreated(env, snapshot, created) {
  const { boardId, observedAt, articles } = snapshot;
  const notices = created.map(({ id, post }) => {
    const article = articles.find((row) => row.post === post);
    if (!article) throw new Rejected('Unknown committed post');
    return { id, boardId, title: article.title, registeredAt: article.registeredAt.slice(0, 10) };
  });
  await sendReport(env, 'ingest', { observedAt, notices });
}

/** @param {Env} env @param {'batch'|'ingest'} action @param {object} data */
async function sendReport(env, action, data) {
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

/** @param {number} time */
const day = (time) => new Date(time + 9 * 3600_000).toISOString().slice(0, 10);

/** @param {Env} env @param {Snapshot[]} snapshots @param {number} finishedAt */
export async function publish(env, snapshots, finishedAt) {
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
