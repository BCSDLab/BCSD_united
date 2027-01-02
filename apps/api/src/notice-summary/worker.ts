import { timingSafeEqual } from 'node:crypto';
import { CLOSED_NOTICE_TITLE, describesClosedNotice } from '@api/domains/community/summary';
import { acceptBatch, collectedViews } from './batch';
import {
  dailyRequest,
  isDailyDue,
  koreanDate,
  MODEL,
  modelRequest,
  modelResponse,
  monthKey,
  type Inference,
  type Receipt,
} from './contract';
import { checkRetainedEdition, publishDaily } from './daily';
import { EnglishValidationError, prepareEnglish, translateEnglish } from './english';
import { readNoticeSource } from './feed';
import { discoverNotices } from './inbox';
import { monthlyNotices, processNotice } from './jobs';
import { PosterError, transcribePosters } from './poster';
import {
  claimNext,
  finish,
  hasPendingNotice,
  keepTranslation,
  markTranslationChanged,
  refreshFeed,
  saveSummary,
  state,
  sync,
  type EnglishResult,
} from './store';

const reply = (value: unknown, status = 200) =>
  Response.json(value, { status, headers: { 'Cache-Control': 'no-store' } });

// The authenticated runner is only a model transport. It cannot submit a URL, a summary or an arbitrary DB update.
function inference(socket: WebSocket): Inference {
  return async (prompt, record) => {
    const id = crypto.randomUUID();
    const packet = JSON.stringify(modelRequest.parse({ id, prompt }));
    const { promise, resolve, reject } = Promise.withResolvers<string>();
    function failed() {
      reject(new Error('Model transport ended'));
    }
    function receive(event: MessageEvent) {
      if (typeof event.data !== 'string' || event.data.length > 256 * 1024) {
        failed();
        return;
      }
      resolve(event.data);
    }
    const timer = setTimeout(failed, 150_000);
    socket.addEventListener('message', receive);
    socket.addEventListener('close', failed);
    socket.addEventListener('error', failed);
    let measured = null;
    let requested = false;
    try {
      if (socket.readyState !== WebSocket.OPEN) throw new Error('Model transport ended');
      socket.send(packet);
      requested = true;
      const answer = modelResponse.parse(JSON.parse(await promise));
      if (answer.id !== id) throw new Error('Mismatched model reply');
      if ('posterError' in answer && prompt.poster) {
        requested = false;
        throw new PosterError(answer.posterError);
      }
      if ('posterError' in answer) throw new Error('Unexpected media response');
      measured = answer.usage;
      if (answer.content === null) throw new Error('Inference unavailable');
      return answer.content;
    } finally {
      if (requested) record(measured);
      clearTimeout(timer);
      socket.removeEventListener('message', receive);
      socket.removeEventListener('error', failed);
      socket.removeEventListener('close', failed);
    }
  };
}

export async function executeOne(db: D1Database, month: string | null, infer: Inference, load = readNoticeSource) {
  const job = await claimNext(db, Date.now(), month);
  if (!job) return { status: 'idle' };
  const result: EnglishResult = { status: 'FAILED', failure: 'SOURCE', usage: [], fingerprint: null, version: null };
  let summary = 'CACHED';
  let source;
  try {
    source = await load(job);
  } catch (error) {
    if (!(error instanceof Error && /^(?:KOIN (?:source|notice|content)|Invalid KOIN content)/.test(error.message)))
      throw error;
  }
  const usable = source && source.title === job.title.normalize('NFC').trim() && source.version;
  const closed = CLOSED_NOTICE_TITLE.test(job.title);
  const reusable = (items: typeof job.items) =>
    items.length > 0 && (!closed || describesClosedNotice(items.map((item) => item.text)));
  const cachedItems = reusable(job.items);
  if (job.cachedTitle && !source) {
    await keepTranslation(db, job, Date.now());
    return { id: job.id, status: 'FAILED', summary, failure: 'SOURCE', calls: 0 };
  }
  if (
    source &&
    usable &&
    job.cachedTitle &&
    (cachedItems || (job.skipped && !source.struckOnly && !source.posters.length && !source.existing.length)) &&
    job.fingerprint === source.fingerprint &&
    (job.cachedBody ? job.cachedBody === source.bodyVersion : job.cachedVersion === source.version)
  ) {
    await keepTranslation(db, job, Date.now(), source);
    return { id: job.id, status: 'SUCCESS', summary, failure: null, calls: 0 };
  }
  if (job.verifying) await markTranslationChanged(db, job);
  if (source && usable) {
    result.version = source.version;
    result.bodyVersion = source.bodyVersion;
    result.portalNum = source.portalNum;
    result.fingerprint = source.fingerprint;
    if (source.posters.length) {
      try {
        // Poster transcription is preparation for the English body, including when a Korean summary already exists.
        source.attachmentTexts = await transcribePosters(source.posters, infer, (u) => result.usage.push(u));
      } catch (error) {
        result.failure = error instanceof PosterError ? error.message : 'POSTER_INFERENCE';
        summary = 'DEFERRED';
      }
    }
    let items = source.fingerprint === job.fingerprint && cachedItems ? job.items : [];
    const skipKnownEmpty =
      job.skipped &&
      !source.struckOnly &&
      job.fingerprint === source.fingerprint &&
      !source.existing.length &&
      !source.attachmentTexts.length;
    if (summary !== 'DEFERRED' && !items.length && !skipKnownEmpty) {
      const reuse = !source.struckOnly && reusable(source.existing);
      const generated: Receipt = reuse
        ? {
            runId: job.runId,
            articleId: job.id,
            model: MODEL,
            fingerprint: source.fingerprint,
            status: 'SUCCESS',
            failure: null,
            items: source.existing,
            usage: [],
          }
        : await processNotice(job, source, infer);
      summary = reuse ? 'ORIGIN' : generated.status;
      if (!(await saveSummary(db, job, generated, Date.now(), reuse))) throw new Error('Stale summary lease');
      items = generated.items;
      if (generated.status === 'FAILED') result.failure = `SUMMARY_${generated.failure}`;
    }
    if (summary !== 'FAILED' && summary !== 'DEFERRED') {
      try {
        const title =
          !source.struckOnly && job.cachedVersion === source.version && job.cachedTitle ? job.cachedTitle : job.title;
        const plan = prepareEnglish(title, source.html, items, source.attachmentTexts);
        const translation = await translateEnglish(plan, (prompt) => infer(prompt, (u) => result.usage.push(u)));
        if (Buffer.byteLength(translation.content) > 1_600_000) throw new EnglishValidationError('size');
        result.translated = translation;
        if (
          job.verifying &&
          cachedItems &&
          summary === 'CACHED' &&
          source.registeredAt.slice(0, 10) === job.registeredAt
        )
          result.reusedSummaryHtml = source.html;
        result.status = 'SUCCESS';
        result.failure = null;
      } catch (error) {
        result.failure = error instanceof EnglishValidationError ? `EN_${error.category}` : 'INFERENCE';
      }
    }
  }
  if (!(await finish(db, job, result, Date.now()))) throw new Error('Stale translation lease');
  return { id: job.id, summary, status: result.status, failure: result.failure, calls: result.usage.length };
}

const MAX_DAILY_REQUEST_CHARS = 256;

async function executeDaily(db: D1Database, input: string, infer: Inference) {
  const request = dailyRequest.parse(JSON.parse(input));
  const views = await collectedViews(db, request);
  if (!views) throw new Error('Notice collection changed during execution');
  return publishDaily(db, { ...request, views }, infer);
}

function execute(db: D1Database, month: string | null, daily: boolean) {
  const [client, server] = Object.values(new WebSocketPair());
  server.accept();
  server.addEventListener(
    'message',
    async (event) => {
      if (
        typeof event.data !== 'string' ||
        (daily ? event.data.length > MAX_DAILY_REQUEST_CHARS : event.data !== 'start')
      ) {
        server.close(4000, 'invalid request');
        return;
      }
      try {
        const result = daily
          ? await executeDaily(db, event.data, inference(server))
          : await executeOne(db, month, inference(server));
        if (server.readyState === WebSocket.OPEN) {
          server.send(JSON.stringify({ result }));
          server.close(1000);
        }
      } catch (error) {
        console.error({ event: 'notice-execution-failed', error: error instanceof Error ? error.name : 'unknown' });
        if (server.readyState === WebSocket.OPEN) server.close(4001, 'execution failed');
      }
    },
    { once: true },
  );
  return new Response(null, { status: 101, webSocket: client });
}

export default {
  async fetch(request: Request, env: NoticeSummaryEnv): Promise<Response> {
    const url = new URL(request.url);
    const batch = url.pathname === '/batch' || url.pathname === '/ingest';
    const token = batch ? env.NOTICE_BATCH_TOKEN : env.NOTICE_EXECUTOR_TOKEN;
    const authorization = Buffer.from(request.headers.get('Authorization') ?? '');
    const expected = Buffer.from(`Bearer ${token}`);
    if (
      !token ||
      token.length < 32 ||
      authorization.length !== expected.length ||
      !timingSafeEqual(authorization, expected)
    )
      return reply({ error: 'unauthorized' }, 401);
    if (url.search) return reply({ error: 'not-found' }, 404);
    if (batch) {
      if (request.method !== 'POST') return reply({ error: 'not-found' }, 404);
      const status = await acceptBatch(env.DB, request, Date.now());
      return reply({ accepted: status === 200 }, status);
    }
    const [, action, month, ...rest] = url.pathname.split('/');
    if (rest.length || (month !== undefined && !monthKey.safeParse(month).success))
      return reply({ error: 'bad-path' }, 400);
    if (
      (action === 'execute' || (action === 'daily' && !month)) &&
      request.method === 'GET' &&
      request.headers.get('Upgrade')?.toLowerCase() === 'websocket'
    ) {
      if (action === 'daily' && !isDailyDue(Date.now())) return reply({ error: 'daily-not-due' }, 409);
      return execute(env.DB, month ?? null, action === 'daily');
    }
    if (request.method !== 'POST') return reply({ error: 'not-found' }, 404);
    const now = Date.now();
    if (action === 'state' && !month) return reply(await state(env.DB, now));
    if (action === 'updates' && !month) {
      try {
        await discoverNotices(env.DB, now);
      } catch (error) {
        // 공개 목록에 장애가 나도 이미 등록한 공지와 재시도는 계속 처리한다.
        if (!(error instanceof Error && error.message.startsWith('KOIN source'))) throw error;
        console.error({ event: 'notice-discovery-failed', error: error.message });
      }
      return reply({ pending: await hasPendingNotice(env.DB, Date.now()) });
    }
    if (action === 'sync' && !month) {
      const finished = await env.DB.prepare(
        'SELECT max(finished_at) AS finished FROM notice_batch WHERE finished_at<=?',
      )
        .bind(now)
        .first<number>('finished');
      if (!finished || koreanDate(finished) !== koreanDate(now)) {
        try {
          await checkRetainedEdition(env.DB, now);
        } catch (error) {
          if (!(
            error instanceof Error &&
            /^(KOIN (source|notice|content)|Invalid KOIN content|Missing notice version)/.test(error.message)
          ))
            throw error;
          console.error({ event: 'retained-edition-check-failed', error: error.message });
        }
        return reply({ error: 'batch-not-ready' }, 409);
      }
      try {
        return reply(await refreshFeed(env.DB, now));
      } catch (error) {
        if (error instanceof Error && error.message.includes('NOTICE_PUBLICATION_IN_PROGRESS'))
          return reply({ error: 'publication-in-progress' }, 409);
        throw error;
      }
    }
    if (action === 'backfill' && month) {
      const rows = await monthlyNotices(month);
      const count = await sync(env.DB, rows, now, 0, true);
      const remaining =
        await env.DB.prepare(`SELECT count(*) AS notices,sum(s.status='SUCCESS') AS summaries,sum(t.status='SUCCESS') AS english
        FROM notice_summaries s LEFT JOIN notice_translations t USING(article_id) WHERE substr(s.registered_at,1,7)=?`)
          .bind(month)
          .first();
      return reply({ month, synced: count, coverage: remaining });
    }
    return reply({ error: 'not-found' }, 404);
  },
} satisfies ExportedHandler<NoticeSummaryEnv>;
