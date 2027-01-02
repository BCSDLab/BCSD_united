import { alertsFor, sendAlert } from './alerts.js';
import { commitBoard, enqueueCreated, findCandidates, publish } from './delivery.js';
import { detailUrl, postVisibility } from './portal.js';
import { article, attachment, listing, readHtml, Rejected } from './source.js';

/** @typedef {<T extends Rpc.Serializable<T>>(name:string, work:()=>Promise<T>, retry?:boolean) => Promise<T>} Run */
/** @typedef {{env:Env,run:Run,sleep:(key:string,seconds:number)=>Promise<void>,observedAt:number,instanceId:string}} Collection */

/** @param {Collection} context @param {number} boardId */
async function collect({ env, run, observedAt, instanceId }, boardId) {
  const rows = await run(`list-${boardId}`, () => listing(boardId));
  const articles = [];
  for (const { post, date } of rows) {
    const key = `${boardId}-${post}`;
    const detail = await run(`article-${key}`, () => article(env.NOTICES, boardId, post));
    if (detail.registeredAt.slice(0, 10) !== date) throw new Rejected(`Source changed for ${key}`);
    const files = new Map();
    for (const file of detail.attachments) {
      const slot = new URL(file.url).searchParams.get('fs');
      const saved = await run(`attachment-${key}-${slot}`, () => attachment(env.NOTICES, boardId, post, file));
      // The MySQL uniqueness key is (article_id, binary SHA-256), not the file name.
      if (!files.has(saved.sha256)) files.set(saved.sha256, saved);
    }
    articles.push({ ...detail, attachments: [...files.values()] });
  }
  articles.sort((a, b) => a.post - b.post);
  const withdrawn = [];
  const restricted = [];
  if (env.MODE !== 'shadow') {
    const posts = articles.map((a) => a.post);
    const missing = await run(`candidates-${boardId}`, () => findCandidates(env, boardId, posts));
    for (const post of missing) {
      const url = detailUrl(boardId, post);
      const visibility = await run(`withdrawal-${boardId}-${post}`, async () => {
        const html = await readHtml(url);
        try {
          return postVisibility(boardId, post, html);
        } catch {
          throw new Rejected(`Unconfirmed withdrawal ${boardId}:${post}`);
        }
      });
      if (visibility === 'withdrawn') withdrawn.push(post);
      if (visibility === 'restricted') restricted.push(post);
    }
    if (restricted.length) {
      // A board-wide permission change is not evidence about individual posts.
      const current = rows[0].post;
      await run(`access-${boardId}`, async () => {
        const html = await readHtml(detailUrl(boardId, current));
        try {
          if (postVisibility(boardId, current, html) === 'visible') return;
        } catch {
          // A login screen or an unfamiliar document cannot prove continued board access.
        }
        throw new Rejected(`Board unavailable ${boardId}`);
      });
    }
  }
  const snapshot = { boardId, observedAt, articles, withdrawn };
  await run(`manifest-${boardId}`, async () => {
    await env.NOTICES.put(`runs/${instanceId}/${boardId}.json`, JSON.stringify(snapshot), {
      httpMetadata: { contentType: 'application/json' },
    });
  });
  const receipt = env.MODE === 'shadow' ? null : await run(`commit-${boardId}`, () => commitBoard(env, snapshot));
  return { snapshot, receipt, restricted };
}

/** @param {Collection} context */
export async function runBatch(context) {
  const { env, run } = context;
  const webhook = env.NOTICE_SLACK_WEBHOOK;
  if (env.MODE === 'production' && (!env.NOTICE_BATCH_TOKEN || !env.SUMMARY || !webhook)) {
    throw new Rejected('Production publication is not configured');
  }
  // One request chain per board. A failure cannot abandon another board mid-commit.
  /** @type {unknown[]} */
  const failed = [];
  /** @type {Promise<void>[]} */
  const enqueues = [];
  const results = await Promise.allSettled(
    [5, 6, 7].map(async (id) => {
      const result = await collect(context, id);
      const { receipt, snapshot } = result;
      if (env.MODE === 'production' && receipt?.created.length) {
        // Attach the rejection handler immediately; a slow enqueue cannot hold up another board or the daily report.
        enqueues.push(
          run(`enqueue-${id}`, () => enqueueCreated(env, snapshot, receipt.created)).catch((error) => {
            failed.push(error);
          }),
        );
      }
      return result;
    }),
  );
  const boards = [];
  /** @type {import('./delivery.js').Snapshot[]} */
  const snapshots = [];
  for (const result of results) {
    if (result.status === 'rejected') {
      failed.push(result.reason);
      continue;
    }
    const { snapshot, receipt } = result.value;
    const { boardId, articles } = snapshot;
    snapshots.push(snapshot);
    boards.push({
      boardId,
      articles: articles.length,
      attachments: articles.reduce((sum, article) => sum + article.attachments.length, 0),
      committed: receipt?.accepted ?? 0,
      withdrawn: receipt?.withdrawn ?? 0,
      restricted: result.value.restricted,
      created: receipt?.created.length ?? 0,
    });
    if (env.MODE !== 'production' || !receipt || !webhook) continue;
    for (const { post, id } of receipt.created) {
      const item = articles.find((a) => a.post === post);
      if (!item) throw new Rejected('Unknown committed post');
      for (const { action, body } of alertsFor(item.title, id)) {
        try {
          // Only an explicit rate-limit rejection proves that Slack did not accept the message.
          const key = `approval-${action}-${id}`;
          for (let attempt = 0; ; attempt++) {
            const delay = await run(`${key}-${attempt}`, () => sendAlert(webhook, body), false);
            if (!delay) break;
            if (attempt === 2) throw new Rejected('Approval rate limit persisted');
            await context.sleep(`${key}-delay-${attempt}`, delay);
          }
        } catch (error) {
          failed.push(error);
        }
      }
    }
  }
  let publication = null;
  try {
    if (env.MODE === 'production' && snapshots.length === 3) {
      // Persist the completion time outside the POST retry. It is also the D1 idempotency key.
      const finishedAt = await run('finished-at', async () => Date.now());
      publication = await run('publish', () => publish(env, snapshots, finishedAt));
    }
  } catch (error) {
    failed.unshift(error);
  }
  await Promise.all(enqueues);
  if (failed.length) throw failed[0];
  return { mode: env.MODE, boards, publication };
}
