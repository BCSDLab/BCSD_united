import { alertsFor, sendAlert } from './alerts.js';
import { commitBoard, findCandidates, publish } from './delivery.js';
import { detailUrl, isWithdrawn } from './portal.js';
import { article, attachment, listing, readHtml, Rejected } from './source.js';

/** @typedef {<T extends Rpc.Serializable<T>>(name:string, work:()=>Promise<T>, retry?:boolean) => Promise<T>} Run */
/** @typedef {{env:Env,run:Run,observedAt:number,instanceId:string}} Collection */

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
  if (env.MODE !== 'shadow') {
    const posts = articles.map((a) => a.post);
    const missing = await run(`candidates-${boardId}`, () => findCandidates(env, boardId, posts));
    for (const post of missing) {
      const url = detailUrl(boardId, post);
      if (await run(`withdrawal-${boardId}-${post}`, async () => isWithdrawn(await readHtml(url))))
        withdrawn.push(post);
    }
  }
  const snapshot = { boardId, observedAt, articles, withdrawn };
  await run(`manifest-${boardId}`, async () => {
    await env.NOTICES.put(`runs/${instanceId}/${boardId}.json`, JSON.stringify(snapshot), {
      httpMetadata: { contentType: 'application/json' },
    });
  });
  const receipt = env.MODE === 'shadow' ? null : await run(`commit-${boardId}`, () => commitBoard(env, snapshot));
  return { snapshot, receipt };
}

/** @param {Collection} context */
export async function runBatch(context) {
  const { env, run } = context;
  const webhook = env.NOTICE_SLACK_WEBHOOK;
  if (env.MODE === 'production' && (!env.NOTICE_BATCH_TOKEN || !env.SUMMARY || !webhook)) {
    throw new Rejected('Production publication is not configured');
  }
  // One request chain per board. A failure cannot abandon another board mid-commit.
  const results = await Promise.allSettled([5, 6, 7].map((id) => collect(context, id)));
  const boards = [];
  /** @type {import('./delivery.js').Snapshot[]} */
  const snapshots = [];
  const failed = [];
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
      created: receipt?.created.length ?? 0,
    });
    if (env.MODE !== 'production' || !receipt || !webhook) continue;
    for (const { post, id } of receipt.created) {
      const item = articles.find((a) => a.post === post);
      if (!item) throw new Rejected('Unknown committed post');
      for (const { action, body } of alertsFor(item.title, id)) {
        try {
          // Slack's incoming webhook has no idempotency key. Do not replay an ambiguous delivery.
          await run(`approval-${action}-${id}`, () => sendAlert(webhook, body), false);
        } catch (error) {
          failed.push(error);
        }
      }
    }
  }
  let publication = null;
  if (env.MODE === 'production' && snapshots.length === 3) {
    // Persist the completion time outside the POST retry. It is also the D1 idempotency key.
    const finishedAt = await run('finished-at', async () => Date.now());
    publication = await run('publish', () => publish(env, snapshots, finishedAt));
  }
  if (failed.length) throw failed[0];
  return { mode: env.MODE, boards, publication };
}
