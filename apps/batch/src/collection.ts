import { alertsFor, sendAlert } from './alerts.ts';
import { loginPortal } from './auth.ts';
import { commitBoard, enqueueCreated, findCandidates, publish } from './delivery.ts';
import { detailUrl as jobDetailUrl, postVisibility as jobPostVisibility } from './job.ts';
import { detailUrl, postVisibility } from './portal.ts';
import { writeSnapshot } from './notice-mirror.ts';
import { article, attachment, listing, readHtml, Rejected, type Article, type StoredAttachment } from './source.ts';
import type { PortalRequest, PortalSession } from './auth.ts';
import type { Receipt, Snapshot } from './delivery.ts';
import type { WorkflowTimeoutDuration } from 'cloudflare:workers';

export type Run = <T extends Rpc.Serializable<T>>(
  name: string,
  work: () => Promise<T>,
  retry?: boolean,
  timeout?: WorkflowTimeoutDuration,
) => Promise<T>;
export type Collection = {
  env: Env;
  run: Run;
  sleep: (key: string, seconds: number) => Promise<void>;
  observedAt: number;
  instanceId: string;
  login?: (env: Env) => Promise<PortalSession>;
};

export const PUBLIC_BOARDS = [5, 6, 7];
export const PRIVATE_BOARDS = [8, 12, 13];

function boardDetailUrl(boardId: number, post: number): string {
  return boardId === 8 ? jobDetailUrl(post) : detailUrl(boardId, post);
}

function boardVisibility(boardId: number, post: number, html: string): 'visible' | 'withdrawn' | 'restricted' {
  return boardId === 8 ? jobPostVisibility(post, html) : postVisibility(boardId, post, html);
}

async function collectBoard(
  { env, run, observedAt, instanceId }: Collection,
  boardId: number,
  request?: PortalRequest,
) {
  const rows = await run(`list-${boardId}`, () => listing(boardId, request));
  const articles: Article[] = [];
  for (const { post, date } of rows) {
    const key = `${boardId}-${post}`;
    const detail = await run(`article-${key}`, () => article(env.NOTICES, boardId, post, request));
    if (detail.registeredAt.slice(0, 10) !== date) throw new Rejected(`Source changed for ${key}`);
    const files = new Map<string, StoredAttachment>();
    for (const [index, file] of detail.attachments.entries()) {
      const slot = new URL(file.url).searchParams.get('fs') ?? `file-${index + 1}`;
      const saved = await run(`attachment-${key}-${slot}`, () => attachment(env.NOTICES, boardId, post, file, request));
      // The MySQL uniqueness key is (article_id, binary SHA-256), not the file name.
      if (!files.has(saved.sha256)) files.set(saved.sha256, saved);
    }
    articles.push({ ...detail, attachments: [...files.values()] });
  }
  articles.sort((a, b) => a.post - b.post);
  const withdrawn: number[] = [];
  const restricted: number[] = [];
  if (env.MODE !== 'shadow') {
    const posts = articles.map((a) => a.post);
    const missing = await run(`candidates-${boardId}`, () => findCandidates(env, boardId, posts));
    for (const post of missing) {
      const url = boardDetailUrl(boardId, post);
      const visibility = await run(`withdrawal-${boardId}-${post}`, async () => {
        const html = await readHtml(url, request);
        try {
          return boardVisibility(boardId, post, html);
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
        const html = await readHtml(boardDetailUrl(boardId, current), request);
        try {
          if (boardVisibility(boardId, current, html) === 'visible') return;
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

async function collectPrivate(context: Collection, boardId: number) {
  const login = context.login ?? loginPortal;
  return context.run(
    `collect-private-${boardId}`,
    async () => {
      const session = await login(context.env);
      const request: PortalRequest = (url, init) => session.request(url, init);
      const directRun: Run = (_name, work) => work();
      return collectBoard({ ...context, run: directRun }, boardId, request);
    },
    true,
    '30 minutes',
  );
}

async function recordPrivateResult(
  context: Collection,
  result: Awaited<ReturnType<typeof collectPrivate>>,
  failed: unknown[],
) {
  const { env, run, sleep } = context;
  const { snapshot, receipt } = result;
  if (!snapshot || !receipt) return;
  const { boardId, articles } = snapshot;
  const webhook = env.NOTICE_SLACK_WEBHOOK;
  if (env.MODE !== 'production' || !webhook || boardId === 13) return;
  for (const { post, id } of receipt.created) {
    const item = articles.find((a) => a.post === post);
    if (!item) throw new Rejected('Unknown committed post');
    for (const { action, body } of alertsFor(item.title, id)) {
      try {
        const key = `approval-${action}-${id}`;
        for (let attempt = 0; ; attempt++) {
          const delay = await run(`${key}-${attempt}`, () => sendAlert(webhook, body), false);
          if (!delay) break;
          if (attempt === 2) throw new Rejected('Approval rate limit persisted');
          await sleep(`${key}-delay-${attempt}`, delay);
        }
      } catch (error) {
        failed.push(error);
      }
    }
  }
}

export async function runBatch(context: Collection) {
  const { env, run } = context;
  const webhook = env.NOTICE_SLACK_WEBHOOK;
  if (env.MODE === 'production' && (!env.NOTICE_BATCH_TOKEN || !env.SUMMARY || !webhook)) {
    throw new Rejected('Production publication is not configured');
  }
  // One request chain per board. A failure cannot abandon another board mid-commit.
  const failed: unknown[] = [];
  async function mirror({ snapshot, receipt }: { snapshot: Snapshot; receipt: Receipt | null }) {
    const db = env.DB;
    if (env.MODE !== 'production' || !db || !receipt) return;
    try {
      await run(`mirror-${snapshot.boardId}`, () => writeSnapshot(db, snapshot, receipt.created));
    } catch (error) {
      // The Java commit is durable. Mirror failures must not swallow new article notifications.
      failed.push(error);
    }
  }
  const results = await Promise.allSettled(
    PUBLIC_BOARDS.map(async (id) => {
      const result = await collectBoard(context, id);
      await mirror(result);
      const { receipt, snapshot } = result;
      if (env.MODE === 'production' && receipt?.created.length) {
        try {
          // 다른 게시판이나 Slack 전송을 기다리지 않고 이 게시판의 저장 직후 요약을 요청한다.
          await run(`enqueue-${id}`, () => enqueueCreated(env, snapshot, receipt.created));
        } catch (error) {
          // 알림과 수집 완료 보고는 계속한다. 누락된 공지는 공개 목록에서도 확인한다.
          failed.push(error);
        }
      }
      return result;
    }),
  );
  const boards: {
    boardId: number;
    articles: number;
    attachments: number;
    committed: number;
    withdrawn: number;
    restricted: number[];
    created: number;
  }[] = [];
  const snapshots: Snapshot[] = [];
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
  let publication: { date: string; finishedAt: number; views: number } | null = null;
  if (env.MODE === 'production' && snapshots.length === 3) {
    // Persist the completion time outside the POST retry. It is also the D1 idempotency key.
    const finishedAt = await run('finished-at', async () => Date.now());
    publication = await run('publish', () => publish(env, snapshots, finishedAt));
  }
  if (env.MODE !== 'shadow' && env.PRIVATE_NOTICES === 'true') {
    for (const boardId of PRIVATE_BOARDS) {
      let result;
      try {
        result = await collectPrivate(context, boardId);
      } catch (error) {
        failed.push(error);
        continue;
      }
      await mirror(result);
      const { snapshot, receipt } = result;
      boards.push({
        boardId,
        articles: snapshot.articles.length,
        attachments: snapshot.articles.reduce((sum, article) => sum + article.attachments.length, 0),
        committed: receipt?.accepted ?? 0,
        withdrawn: receipt?.withdrawn ?? 0,
        restricted: result.restricted,
        created: receipt?.created.length ?? 0,
      });
      if (env.MODE === 'production' && receipt?.created.length) {
        try {
          await run(`enqueue-${boardId}`, () => enqueueCreated(env, snapshot, receipt.created));
        } catch (error) {
          failed.push(error);
        }
      }
      try {
        await recordPrivateResult(context, result, failed);
      } catch (error) {
        failed.push(error);
      }
    }
  }
  if (failed.length) throw failed[0];
  return { mode: env.MODE, boards, publication };
}
