import { createHash } from 'node:crypto';
import assert from 'node:assert/strict';
import test from 'node:test';
import { setTimeout as delay } from 'node:timers/promises';
import { alertsFor } from '../src/alerts.js';
import { runBatch } from '../src/collection.js';
import { serveContent } from '../src/content.js';
import { commitBoard, findCandidates, publish } from '../src/delivery.js';
import { attachment, readHtml, Rejected } from '../src/source.js';

const labels = { 14: '일반공지사항', 15: '장학공지사항', 16: '학사공지사항' };
const token = 'd'.repeat(64);
const observedAt = Date.parse('2027-01-01T00:02:00+09:00');
const header = { 'Content-Type': 'text/html; charset=utf-8' };
const asHtml = (value) => new Response(value, { headers: header });
const hash = (bytes) => createHash('sha256').update(bytes).digest('hex');

function restrictedPage(url) {
  return asHtml(`<link href="/eXPortal/ctt/css/error.css">
    <script>var requestUrl = "${url.pathname}${url.search}";</script>
    <div id="postReadErrDiv" class="bc-s-poplayout"><h2>권한안내</h2><p class="bc-s-boxgray">Access is denied</p></div>`);
}

function portalPage(url) {
  const b = Number(url.searchParams.get('b'));
  const post = Number(url.searchParams.get('p'));
  const title = `<title>${labels[b]}</title>`;
  if (url.searchParams.get('a') === 'fd')
    return new Response('한글 파일', { headers: { 'Content-Disposition': 'attachment; filename=a.txt' } });
  if (!post) {
    const rows = Array.from({ length: 60 }, (_, idx) => {
      const n = idx + 1;
      return `<tr data-name="post_list" data-url="/ctt/bb/bulletin?b=${b}&dm=r&p=${n}"><td>${n}</td><td>일반</td><td>제목</td><td>${n === 60 ? '2027-01-01' : '2026-12-31'}</td><td>학생처</td><td>1</td></tr>`;
    });
    return asHtml(`${title}<table id="boardTypeList"><tbody>${rows.join('')}</tbody></table>`);
  }
  if (post === 80)
    return asHtml(
      `${title}<div class="bc-s-poplayout"><h2>페이지 접근 안내</h2><p class="bc-s-boxgray">죄송합니다. 요청하신 페이지는 존재하지 않는 페이지입니다.</p></div>`,
    );
  if (post === 82) return restrictedPage(url);
  const name = post === 60 && b === 14 ? '[수강신청] 2027학년도 1학기 수강신청 안내' : `공지 ${b}:${post}`;
  const files =
    post === 60
      ? `<ul id="tx_attach_list"><li><dt class="tx-name"><a href="/ctt/bb/bulletin?b=${b}&p=${post}&a=fd&fs=1">문서.txt</a></dt></li></ul>`
      : '';
  return asHtml(`${title}<input id="postViewUrl" value="${url.href}"><table class="kut-board-title-table"><thead><tr><th>${name}</th></tr></thead>
    <tbody><tr><td>학생처</td><td>${post === 60 ? '2027-01-01' : '2026-12-31'} 00:01:00</td><td>${100 + b}</td></tr></tbody></table>
    <div class="bc-s-post-ctnt-area"><p>원문 ${post}</p></div>${files}`);
}

function scenario(t, mode, fail = '') {
  t.mock.method(Date, 'now', () => observedAt + 1500);
  const writes = new Map();
  const messages = [];
  const ingested = [];
  const approvals = [];
  const commits = [];
  const attempts = [];
  const env = {
    MODE: mode,
    NOTICES: {
      async head(key) {
        const bytes = writes.get(key);
        return bytes && { size: bytes.length, checksums: { toJSON: () => ({ sha256: hash(bytes) }) } };
      },
      async put(k, v, opts) {
        if (opts?.sha256) assert.equal(hash(v), opts.sha256);
        writes.set(k, v);
      },
    },
  };
  if (mode !== 'shadow') env.NOTICE_INGEST_TOKEN = token;
  if (mode === 'production')
    Object.assign(env, {
      NOTICE_BATCH_TOKEN: 'b'.repeat(64),
      NOTICE_SLACK_WEBHOOK: 'https://hooks.slack.com/services/fake/unit/test',
      SUMMARY: {
        async fetch(url, init) {
          assert.equal(init.headers.Authorization, `Bearer ${env.NOTICE_BATCH_TOKEN}`);
          const msg = JSON.parse(init.body);
          if (new URL(url).pathname === '/ingest') {
            if (fail === 'ingest') return new Response('unavailable', { status: 503 });
            ingested.push(msg);
            return Response.json({ accepted: true });
          }
          assert.equal(new URL(url).pathname, '/batch');
          attempts.push(msg.finishedAt);
          if (attempts.length === 1) return new Response('source unavailable', { status: 503 });
          messages.push(msg);
          return Response.json({ accepted: true });
        },
      },
    });
  let checkingAccess = false;
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const u = new URL(input);
    assert.equal(init.redirect, 'manual');
    if (u.hostname === 'portal.koreatech.ac.kr') {
      assert.equal(init.headers['X-Koin-Service-Token'], undefined);
      assert.match(init.headers['User-Agent'], /^KOIN-/);
      if (
        u.searchParams.get('b') === '15' &&
        ((fail === 'file' && u.searchParams.get('a') === 'fd') ||
          (fail === 'withdrawal' && u.searchParams.get('p') === '81'))
      )
        return asHtml('login required');
      if (u.searchParams.get('b') === '15') {
        if (checkingAccess && fail === 'denied') return restrictedPage(u);
        if (checkingAccess && fail === 'login') return asHtml('login required');
        if (u.searchParams.get('p') === '82') checkingAccess = true;
      }
      return portalPage(u);
    }
    if (u.hostname === 'hooks.slack.com') {
      approvals.push(JSON.parse(init.body));
      if (fail === 'uncertain') throw new Error('connection reset');
      if (fail === 'rate-limit' && approvals.length === 1)
        return new Response('slow down', { status: 429, headers: { 'Retry-After': '37' } });
      return new Response('ok');
    }
    assert.notEqual(mode, 'shadow');
    assert.equal(u.hostname, mode === 'stage' ? 'api.stage.koreatech.in' : 'api.koreatech.in');
    assert.equal(init.headers['X-Koin-Service-Token'], token);
    const data = JSON.parse(init.body);
    if (u.pathname.endsWith('/candidates')) return Response.json({ posts: [80, 81, 82] });
    assert.equal(u.pathname, '/internal/notice-batch/snapshot');
    const seen = commits.some((c) => c.boardId === data.boardId);
    commits.push(data);
    return Response.json({
      boardId: data.boardId,
      accepted: data.articles.length,
      withdrawn: 1,
      created: seen ? [] : [{ post: 60, id: 500 + data.boardId }],
    });
  });
  const run = async (_key, fn, retry = true) => {
    try {
      return await fn();
    } catch (e) {
      if (retry && !(e instanceof Rejected)) return fn();
      throw e;
    }
  };
  const delays = [];
  const sleep = async (_key, seconds) => {
    delays.push(seconds);
  };
  return {
    context: { env, run, sleep, observedAt, instanceId: 'run-a' },
    writes,
    messages,
    ingested,
    approvals,
    commits,
    attempts,
    delays,
  };
}

test('shadow archives all sources and hashes without credentials or any API calls', async (t) => {
  const s = scenario(t, 'shadow');
  const result = await runBatch(s.context);
  assert.equal(result.publication, null);
  for (const b of [5, 6, 7]) {
    const data = JSON.parse(s.writes.get(`runs/run-a/${b}.json`));
    assert.equal(data.articles.length, 60);
    const item = data.articles.at(-1);
    assert.equal(item.attachments[0].sha256, hash('한글 파일'));
    assert.equal(hash(s.writes.get(`articles/content/board_${b}/${item.contentSha256}.txt`)), item.contentSha256);
    assert.equal(item.hit, b + 109);
  }
  assert.deepEqual([...s.messages, ...s.approvals, ...s.commits], []);
});

test('a new run archives its own receipt but never rewrites identical content or attachment slots', async (t) => {
  const { context, writes } = scenario(t, 'shadow');
  await runBatch(context);
  const put = t.mock.method(context.env.NOTICES, 'put');
  await runBatch({ ...context, instanceId: 'run-b' });
  assert.deepEqual(
    put.mock.calls.map((call) => call.arguments[0]).sort(),
    [5, 6, 7].map((id) => `runs/run-b/${id}.json`),
  );
  for (const id of [5, 6, 7]) assert.equal(writes.get(`runs/run-a/${id}.json`), writes.get(`runs/run-b/${id}.json`));
});

test('same-size slot replacements are saved and unchanged multipart content is compared without a new upload', async (t) => {
  const file = { name: 'report.pdf', url: 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&p=90&a=fd&fs=1' };
  let archived = Buffer.from('before');
  const writes = [];
  const bucket = {
    async head() {
      return {
        size: archived.length,
        etag: 'multipart',
        checksums: { toJSON: () => ({ sha256: archived.length <= 5 * 1024 * 1024 ? hash(archived) : undefined }) },
      };
    },
    async get() {
      return { body: new Response(archived).body };
    },
    async put(key, data) {
      archived = Buffer.from(data);
      writes.push(key);
    },
  };
  let source = Buffer.from('update');
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(source, { headers: { 'Content-Disposition': 'attachment; filename=report.pdf' } }),
  );
  await attachment(bucket, 5, 90, file);
  assert.deepEqual(archived, source);
  assert.deepEqual(writes, ['attachments/board_5/90/1']);
  archived = Buffer.alloc(5 * 1024 * 1024 + 1, 3);
  source = archived;
  assert.equal((await attachment(bucket, 5, 90, file)).sha256, hash(archived));
  assert.equal(writes.length, 1);
  source = Buffer.from('shrunk');
  await attachment(bucket, 5, 90, file);
  assert.deepEqual(archived, source);
});

test('a file changing between a multipart comparison and upload never replaces the old copy', async (t) => {
  const file = { name: 'poster.pdf', url: 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&p=90&a=fd&fs=2' };
  const size = 5 * 1024 * 1024 + 1;
  const bodies = [Buffer.alloc(size, 1), Buffer.alloc(size, 2)];
  const actions = [];
  const bucket = {
    async head() {
      return { size, checksums: { toJSON: () => ({}) }, customMetadata: { sha256: hash(Buffer.alloc(size)) } };
    },
    async createMultipartUpload() {
      return {
        async uploadPart(partNumber) {
          actions.push('part');
          return { partNumber };
        },
        async abort() {
          actions.push('abort');
        },
        async complete() {
          actions.push('complete');
        },
      };
    },
  };
  t.mock.method(
    globalThis,
    'fetch',
    async () => new Response(bodies.shift(), { headers: { 'Content-Disposition': 'attachment; filename=poster.pdf' } }),
  );
  await assert.rejects(attachment(bucket, 5, 90, file), /changed during collection/);
  assert.deepEqual(actions, ['part', 'abort']);
});

test('an incomplete file blocks its board and the daily snapshot, not successful boards', async (t) => {
  const s = scenario(t, 'production', 'file');
  await assert.rejects(runBatch(s.context), /Unexpected portal document/);
  assert.deepEqual(s.commits.map((b) => b.boardId).sort(), [5, 7]);
  assert.ok(s.commits.every((b) => String(b.withdrawn) === '80'));
  assert.deepEqual(s.ingested.flatMap((event) => event.notices.map((row) => row.id)).sort(), [505, 507]);
  assert.deepEqual(s.attempts, []);
  assert.equal(s.approvals.length, 1);
});

test('only committed new IDs notify, a retried report retains one KST timestamp and portal counts', async (t) => {
  const s = scenario(t, 'production');
  const result = await runBatch(s.context);
  assert.equal(result.publication.views, 3);
  assert.deepEqual(
    result.boards.map((b) => b.restricted),
    [[82], [82], [82]],
  );
  assert.deepEqual(
    s.commits.map((b) => b.withdrawn),
    [[80], [80], [80]],
  );
  assert.deepEqual(s.attempts, [observedAt + 1500, observedAt + 1500]);
  assert.equal(s.messages[0].date, '2027-01-01');
  assert.deepEqual(
    s.messages[0].views.map(({ boardId, post, hit }) => [boardId, post, hit]),
    [
      [5, 60, 114],
      [6, 60, 115],
      [7, 60, 116],
    ],
  );
  assert.equal(s.messages[0].views[0].title, '[수강신청] 2027학년도 1학기 수강신청 안내');
  assert.deepEqual(Object.keys(s.messages[0].views[0]).sort(), ['boardId', 'hit', 'post', 'title']);
  await runBatch(s.context);
  assert.deepEqual(
    s.ingested.sort((a, b) => a.notices[0].id - b.notices[0].id),
    s.messages[0].views.map(({ boardId, title }) => ({
      observedAt,
      notices: [{ id: 500 + boardId, boardId, registeredAt: '2027-01-01', title }],
    })),
  );
  assert.equal(s.approvals.length, 1);
  const [yes, no] = s.approvals[0].blocks[1].elements;
  assert.deepEqual([yes.action_id, no.action_id], ['lecture:detected', 'lecture:detected_ignore']);
  assert.deepEqual(JSON.parse(yes.value), { article_id: 505 });
});

test('a lost detail notification does not repeat board writes or suppress approvals and daily views', async (t) => {
  const s = scenario(t, 'production', 'ingest');
  await assert.rejects(runBatch(s.context), /summary: HTTP 503/);
  assert.deepEqual(s.commits.map(({ boardId }) => boardId).sort(), [5, 6, 7]);
  assert.equal(s.approvals.length, 1);
  assert.equal(s.messages[0].views.length, 3);
});

test('a delayed enqueue starts at its board commit but cannot delay other boards or the daily report', async (t) => {
  const s = scenario(t, 'production');
  const gate = Promise.withResolvers();
  const reported = Promise.withResolvers();
  const originalFetch = s.context.env.SUMMARY.fetch;
  const originalRun = s.context.run;
  const steps = [];
  s.context.run = async (key, work, retry) => {
    steps.push(key);
    return originalRun(key, work, retry);
  };
  s.context.env.SUMMARY.fetch = async (url, init) => {
    if (new URL(url).pathname === '/ingest' && JSON.parse(init.body).notices[0].boardId === 5) {
      await gate.promise;
      return new Response('unavailable', { status: 503 });
    }
    const response = await originalFetch(url, init);
    if (new URL(url).pathname === '/batch' && response.ok) reported.resolve();
    return response;
  };
  let settled = false;
  const collecting = runBatch(s.context);
  collecting.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  try {
    await Promise.race([
      reported.promise,
      delay(3000).then(() => {
        throw new Error('Daily report waited for enqueue');
      }),
    ]);
    assert.ok(steps.indexOf('enqueue-5') > steps.indexOf('commit-5'));
    assert.ok(steps.indexOf('enqueue-5') < steps.indexOf('publish'));
    assert.deepEqual(s.commits.map(({ boardId }) => boardId).sort(), [5, 6, 7]);
    assert.deepEqual(s.ingested.map(({ notices }) => notices[0].boardId).sort(), [6, 7]);
    assert.equal(settled, false);
  } finally {
    gate.resolve();
  }
  await assert.rejects(collecting, /summary: HTTP 503/);
  assert.equal(s.messages.length, 1);
});

test('publication failure still waits for pending enqueues and reports the publication error', async (t) => {
  const s = scenario(t, 'production');
  const gate = Promise.withResolvers();
  const reported = Promise.withResolvers();
  const originalFetch = s.context.env.SUMMARY.fetch;
  let reports = 0;
  s.context.env.SUMMARY.fetch = async (url, init) => {
    if (new URL(url).pathname === '/batch') {
      if (++reports === 2) reported.resolve();
      return new Response('daily unavailable', { status: 503 });
    }
    if (JSON.parse(init.body).notices[0].boardId === 5) await gate.promise;
    return originalFetch(url, init);
  };
  let settled = false;
  const collecting = runBatch(s.context);
  collecting.then(
    () => {
      settled = true;
    },
    () => {
      settled = true;
    },
  );
  try {
    await Promise.race([
      reported.promise,
      delay(3000).then(() => {
        throw new Error('Daily report waited for enqueue');
      }),
    ]);
    assert.equal(settled, false);
  } finally {
    gate.resolve();
  }
  await assert.rejects(collecting, /summary: HTTP 503/);
  assert.equal(reports, 2);
  assert.deepEqual(s.ingested.map(({ notices }) => notices[0].boardId).sort(), [5, 6, 7]);
});

test('stage commits without production alerts and a zero-post KST day remains publishable', async (t) => {
  const s = scenario(t, 'stage');
  const result = await runBatch(s.context);
  assert.equal(result.boards.length, 3);
  assert.equal(s.commits.length, 3);
  assert.deepEqual([...s.approvals, ...s.messages], []);
  const env = {
    MODE: 'production',
    NOTICE_BATCH_TOKEN: token,
    SUMMARY: {
      async fetch(_url, req) {
        s.messages.push(JSON.parse(req.body));
        return Response.json({ accepted: true });
      },
    },
  };
  const next = observedAt + 86_400_000;
  await assert.rejects(publish(env, s.commits, next), /stale/);
  await publish(
    env,
    s.commits.map((s) => ({ ...s, observedAt: next })),
    next + 10,
  );
  assert.deepEqual(s.messages, [{ date: '2027-01-02', finishedAt: next + 10, views: [] }]);
});

test('never trust a wrong board, mismatched commit count, new ID or overlapping candidate', async (t) => {
  const env = { MODE: 'stage', NOTICE_INGEST_TOKEN: token };
  const payload = { boardId: 5, articles: [{ post: 1 }], withdrawn: [] };
  const replies = [
    { posts: [1] },
    { posts: [-2] },
    { boardId: 6 },
    { accepted: 2 },
    { created: [{ post: 9, id: 22 }] },
    {
      created: [
        { post: 1, id: 2 },
        { post: 1, id: 3 },
      ],
    },
  ];
  t.mock.method(globalThis, 'fetch', async (url) =>
    Response.json(
      url.endsWith('/candidates')
        ? replies.shift()
        : { boardId: 5, accepted: 1, withdrawn: 0, created: [], ...replies.shift() },
    ),
  );
  for (let i = 0; i < 2; i++) await assert.rejects(findCandidates(env, 5, [1]), Rejected);
  for (let i = 0; i < 4; i++) await assert.rejects(commitBoard(env, payload), Rejected);
});

test('an unconfirmed withdrawal never commits that board or announces a complete run', async (t) => {
  const s = scenario(t, 'production', 'withdrawal');
  await assert.rejects(runBatch(s.context), /Unconfirmed withdrawal 6:81/);
  assert.deepEqual(s.commits.map((c) => c.boardId).sort(), [5, 7]);
  assert.deepEqual(s.messages, []);
});

for (const failure of ['denied', 'login']) {
  test(`a ${failure} control page stops the board before any withdrawals or publication`, async (t) => {
    const s = scenario(t, 'production', failure);
    await assert.rejects(
      runBatch(s.context),
      (error) => error instanceof Rejected && error.message === 'Board unavailable 6',
    );
    assert.deepEqual(s.commits.map((c) => c.boardId).sort(), [5, 7]);
    assert.deepEqual(s.attempts, []);
  });
}

test('respect explicit Slack Retry-After without repeating a board commit', async (t) => {
  const s = scenario(t, 'production', 'rate-limit');
  await runBatch(s.context);
  assert.deepEqual(s.delays, [37]);
  assert.equal(s.approvals.length, 2);
  assert.deepEqual(s.approvals[0], s.approvals[1]);
  assert.equal(s.commits.length, 3);
  assert.equal(s.messages.length, 1);
});

test('a lost webhook response is reported but never blindly resent', async (t) => {
  const s = scenario(t, 'production', 'uncertain');
  await assert.rejects(runBatch(s.context), /delivery uncertain/);
  assert.equal(s.approvals.length, 1);
  assert.deepEqual(s.delays, []);
  assert.equal(s.messages.length, 1);
});

test('operators only get matching timetable, coop and registration approvals', () => {
  assert.equal(alertsFor('2027학년도 1학기 통학버스 운행계획 안내', 1)[0].action, 'bus');
  assert.equal(alertsFor('[생협] 동계방학 사업장 운영시간 안내', 2)[0].action, 'coop');
  assert.equal(alertsFor('[계절학기] 2027학년도 하계 계절학기 1차 수강신청 안내', 3)[0].action, 'lecture');
  assert.deepEqual(alertsFor('수강신청 및 버스 관련 설문조사 안내', 4), []);
});

test('only the immutable public text address is readable; raw attachments, manifests and shadow mode are private', async () => {
  const address = 'https://koin-notice-batch.bcsdlab.workers.dev/';
  const path = `articles/content/board_5/${hash('본문')}.txt`;
  const env = {
    MODE: 'production',
    NOTICES: {
      async get(key) {
        assert.equal(key, path);
        return { body: new Response('본문').body, size: 6, httpEtag: '"v1"' };
      },
    },
  };
  const res = await serveContent(new Request(address + path), env);
  assert.equal(await res.text(), '본문');
  assert.equal(res.headers.get('content-type'), 'text/plain; charset=utf-8');
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  for (const tag of ['*', 'W/"v1"', '"other", "v1"']) {
    const request = new Request(address + path, { headers: { 'If-None-Match': tag } });
    assert.equal((await serveContent(request, env)).status, 304);
  }
  for (const other of [
    path + '?debug=true',
    path.replace('board_5', 'board_8'),
    'attachments/board_5/1/1',
    'runs/a/5.json',
    'run',
  ]) {
    assert.equal((await serveContent(new Request(address + other), env)).status, 404);
  }
  assert.equal((await serveContent(new Request(address + path), { ...env, MODE: 'shadow' })).status, 404);
  assert.equal((await serveContent(new Request(address + path, { method: 'POST' }), env)).status, 404);
});

test('chunked attachments retain exact bytes across 5 MiB boundaries, abort on interruption', async (t) => {
  const buffer = new Uint8Array(5 * 1024 * 1024 + 12).fill(3);
  buffer[buffer.length - 1] = 41;
  const file = { name: '공고.pdf', url: 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&p=90&a=fd&fs=1' };
  const chunks = [];
  let completed = 0,
    aborted = 0;
  const bucket = {
    async head() {
      return null;
    },
    async createMultipartUpload() {
      return {
        async uploadPart(partNumber, bytes) {
          chunks.push(bytes.slice());
          return { partNumber };
        },
        async complete(parts) {
          assert.equal(parts.length, 2);
          completed++;
        },
        async abort() {
          aborted++;
        },
      };
    },
  };
  t.mock.method(globalThis, 'fetch', async () => {
    let offset = 0;
    const body = new ReadableStream(
      {
        pull(controller) {
          if (offset >= buffer.length) {
            if (completed) controller.error(new Error('truncated'));
            else controller.close();
            return;
          }
          controller.enqueue(buffer.subarray(offset, offset + 47419));
          offset += 47419;
        },
      },
      { highWaterMark: 0 },
    );
    return new Response(body, { headers: { 'Content-Disposition': 'attachment; filename=x.pdf' } });
  });
  const saved = await attachment(bucket, 5, 90, file);
  assert.equal(saved.sha256, hash(buffer));
  assert.deepEqual(
    chunks.map((c) => c.length),
    [5 * 1024 * 1024, 12],
  );
  assert.equal(hash(Buffer.concat(chunks)), saved.sha256);
  await assert.rejects(attachment(bucket, 5, 90, file), /truncated/);
  assert.deepEqual([completed, aborted], [1, 1]);
});

test('source redirects, HTTP rejection, oversized bodies and malformed UTF-8 are not articles', async (t) => {
  const responses = [
    new Response(null, { status: 302 }),
    new Response('no', { status: 403 }),
    new Response('large', { headers: { ...header, 'Content-Length': String(9 * 1024 * 1024) } }),
    asHtml(new Uint8Array([0xf0, 0x8f])),
  ];
  t.mock.method(globalThis, 'fetch', async () => responses.shift());
  for (let i = 0; i < 3; i++) await assert.rejects(readHtml('https://portal.koreatech.ac.kr/'), Rejected);
  await assert.rejects(readHtml('https://portal.koreatech.ac.kr/'), TypeError);
});
