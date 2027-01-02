import assert from 'node:assert/strict';
import test from 'node:test';
import { noticeCacheKeys } from '@koin/notice-source';
import { listNotices, readNoticeSource, type Notice } from './feed';
import { loadImage, transcribePosters } from './poster';

const notice: Notice = {
  id: 22184,
  boardId: 5,
  title: '장학금 안내',
  registeredAt: '2026-12-30',
  updatedAt: '2026-12-30 20:22:55',
};
const row = (changes: Record<string, unknown> = {}) => ({
  id: notice.id,
  board_id: notice.boardId,
  title: notice.title,
  hit: 45,
  registered_at: notice.registeredAt,
  updated_at: notice.updatedAt,
  is_reported: false,
  ...changes,
});
const page = (rows: unknown[], changes: Record<string, unknown> = {}) => ({
  articles: rows,
  total_count: 51,
  current_count: rows.length,
  total_page: 2,
  current_page: 1,
  ...changes,
});
const detail = (changes: Record<string, unknown> = {}) => ({
  id: notice.id,
  board_id: notice.boardId,
  title: notice.title,
  registered_at: notice.registeredAt,
  updated_at: notice.updatedAt,
  author: '취창업지원팀',
  content:
    '<html><head><title>일반공지사항</title><script>base64Payload()</script></head><div class="bc-s-post-ctnt-area"><p>신청 기간: 1월 4일 ~ 2월 5일</p><p>장학금 10만 원</p></div></html>',
  hit: 46,
  ai_summary: { items: [{ text: '오래된 요약' }] },
  url: 'https://evil.test/other-page',
  attachments: [{ url: 'https://evil.test/attachment.pdf' }],
  ...changes,
});
const reply = (value: unknown, status = 200) =>
  new Response(JSON.stringify(value), {
    status,
    headers: { 'content-type': 'application/json' },
  });
const reader = (value: unknown) => (async () => reply(value)) as typeof fetch;

test('aggregate list ignores combined KOIN hits, retaining public boards and page boundaries', async () => {
  const rows = [
    row(),
    row({ id: 22167, board_id: 6, registered_at: '2026-12-30 09:31:00' }),
    row({ id: 22000, board_id: 7 }),
    row({ id: 19000, board_id: 8 }),
    row({ id: 18000, board_id: 9 }),
    row({ id: 21000, board_id: 12 }),
    row({ id: 2, board_id: 14 }),
    row({ id: 3, board_id: 1 }),
    row({ id: -1 }),
    row({ id: 5, hit: -3 }),
    row({ id: 6, is_reported: true }),
    row({ id: 7, title: ' ' }),
    row({ id: 8, registered_at: 'bad' }),
    row({ id: 9, hit: undefined }),
  ];
  let requested = '';
  const read = (async (url: string | URL | Request, init?: RequestInit) => {
    requested = String(url);
    assert.equal(init?.redirect, 'manual');
    assert.equal(init?.headers, undefined);
    return reply(page(rows));
  }) as typeof fetch;
  const first = await listNotices(1, read);
  assert.equal(requested, 'https://api.koreatech.in/articles?boardId=4&page=1&limit=50');
  assert.deepEqual(
    first.notices.map((item) => item.boardId),
    [5, 6, 7, 8, 9, 12, 5, 5],
  );
  assert.deepEqual(first.notices[0], notice);
  assert.equal(first.notices[1]?.registeredAt, '2026-12-30');
  assert.equal(first.hasMore, true);
  const last = await listNotices(2, reader(page([row()], { current_page: 2, total_count: 51 })));
  assert.equal(last.hasMore, false);
  const beyond = await listNotices(3, reader(page([], { current_page: 3, current_count: 0 })));
  assert.equal(beyond.hasMore, false);
});

test('pagination and business failures do not masquerade as an empty terminal page', async () => {
  await assert.rejects(listNotices(0, reader(page([]))), /Invalid notice page/);
  await assert.rejects(listNotices(1.5, reader(page([]))), /Invalid notice page/);
  await assert.rejects(
    listNotices(1, reader({ articles: [], total_page: '2', current_page: 1 })),
    /invalid pagination/,
  );
  await assert.rejects(listNotices(1, reader(page([row()], { current_page: 2 }))), /invalid pagination/);
  await assert.rejects(listNotices(1, reader({ code: 'UNAUTHORIZED', message: 'secret' })), /invalid pagination/);
  await assert.rejects(listNotices(1, (async () => reply({ message: 'private' }, 403)) as typeof fetch), /unavailable/);
});

test('detail extracts actual Korean notice region, ignoring portal head, scripts, summary and attachments', async () => {
  const source = await readNoticeSource(notice, reader(detail()));
  assert.equal(source.articleId, notice.id);
  assert.equal(source.contentText, '신청 기간: 1월 4일 ~ 2월 5일 장학금 10만 원');
  assert.equal(source.content, source.contentText);
  assert.equal(source.title, notice.title);
  assert.deepEqual(source.attachments, []);
  assert.deepEqual(source.attachmentTexts, []);
  assert.equal(source.hasTemporaryAttachmentFailure, false);
  assert.deepEqual(source.existing, []);
  const items = [{ icon: 'x', text: '학교 공지 요약입니다.' }];
  const versioned = await readNoticeSource(
    notice,
    reader(
      detail({
        ai_summary: { status: 'SUCCESS', items },
        translation_source_version: 'b'.repeat(64),
      }),
    ),
  );
  assert.deepEqual(versioned.existing, items);
  assert.equal(versioned.version, 'b'.repeat(64));
  assert.match(source.fingerprint, /^[0-9a-f]{64}$/);
});

test('detail identity mismatch, private board, or failed detail cannot be accepted', async () => {
  await assert.rejects(readNoticeSource({ ...notice, id: -1 }, reader(detail())), /Invalid notice identity/);
  await assert.rejects(readNoticeSource({ ...notice, boardId: 14 }, reader(detail())), /Invalid notice identity/);
  await assert.rejects(readNoticeSource(notice, reader(detail({ id: 99 }))), /identity or content changed/);
  await assert.rejects(readNoticeSource(notice, reader(detail({ board_id: 14 }))), /identity or content changed/);
  await assert.rejects(readNoticeSource(notice, reader(detail({ content: null }))), /identity or content changed/);
  await assert.rejects(readNoticeSource(notice, reader({ code: 'AUTH_REQUIRED' })), /identity or content changed/);
  assert.equal(
    (await readNoticeSource(notice, reader(detail({ content: '<script>no notice</script>' })))).contentText,
    '',
  );
});

test('fingerprint tracks edited title and body but not read counters, metadata or markup churn', async () => {
  const first = await readNoticeSource(notice, reader(detail()));
  const counters = await readNoticeSource(
    notice,
    reader(
      detail({
        hit: 1000,
        updated_at: '2026-12-31 00:00:01',
        ai_summary: { text: 'different' },
        content:
          '<html><head><script>var changed = "base64";</script></head><div class="bc-s-post-ctnt-area">신청 기간: 1월 4일 ~ 2월 5일 <span>장학금 10만 원</span></div></html>',
      }),
    ),
  );
  assert.equal(counters.fingerprint, first.fingerprint);
  assert.notEqual(
    (await readNoticeSource(notice, reader(detail({ title: '장학금 안내 수정' })))).fingerprint,
    first.fingerprint,
  );
  assert.notEqual(
    (await readNoticeSource(notice, reader(detail({ content: '<p>신청 기간: 1월 5일 ~ 2월 5일</p>' })))).fingerprint,
    first.fingerprint,
  );
});

test('portal metadata churn keeps the English edition but changed links or images require a new edition', async () => {
  const source = (script: string, url: string) =>
    readNoticeSource(
      notice,
      reader(
        detail({
          url: 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&ls=60&ln=1&dm=r&p=37786',
          content: `<html><head><script>${script}</script></head><div class="bc-s-post-ctnt-area"><a href="${url}">등록</a><img src="${url}"></div></html>`,
        }),
      ),
    );
  const first = await source('v1', 'https://example.org/start');
  assert.equal(first.portalNum, 37786);
  assert.equal((await source('v2', 'https://example.org/start')).bodyVersion, first.bodyVersion);
  assert.notEqual((await source('v2', 'https://example.org/closed')).bodyVersion, first.bodyVersion);
});

test('Unicode entities and canonically equivalent text hash identically', async () => {
  const a = await readNoticeSource(
    notice,
    reader(detail({ title: 'Café 장학금', content: '<p>신청&nbsp;안내 &amp; Café</p>' })),
  );
  const b = await readNoticeSource(
    notice,
    reader(detail({ title: 'Café 장학금', content: '<p>신청 안내 &amp; Café</p>' })),
  );
  assert.equal(a.contentText, '신청 안내 & Café');
  assert.equal(a.fingerprint, b.fingerprint);
});

test('a fully struck notice keeps its status distinct from empty content without reviving old text or images', async () => {
  const image = 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&a=id&p=7&fn=old.png';
  const read = (content: string) => readNoticeSource(notice, reader(detail({ title: '교육 모집 (마감)', content })));
  const struck = await read(`<strike><b>지금 신청하세요.</b><img src="${image}"></strike><br>`);
  assert.equal(struck.struckOnly, true);
  assert.equal(struck.contentText, '');
  assert.deepEqual(struck.posters, []);
  const empty = await read('<p><strike>&nbsp;</strike><br></p>');
  assert.equal(empty.struckOnly, false);
  assert.notEqual(struck.fingerprint, empty.fingerprint);
  const revised = await read('<s>5명</s> <ins>2명</ins>');
  assert.equal(revised.struckOnly, false);
  assert.equal(revised.contentText, '2명');
  const oldVersion = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(revised.html));
  assert.notEqual(revised.bodyVersion, Buffer.from(oldVersion).toString('hex'));
  const active = await read('2명');
  assert.notEqual(active.fingerprint, revised.fingerprint);
  assert.notEqual((await read('<del>5명</del> <ins>2명</ins>')).fingerprint, active.fingerprint);
  assert.equal(
    (await read('<del><span>5명</span></del> <ins>2명</ins>')).fingerprint,
    (await read('<s>5명</s> <ins>2명</ins>')).fingerprint,
  );
  assert.notEqual(
    (await read('<p>2명</p><del><img src="https://school.test/old.png"></del>')).fingerprint,
    (await read('<p>2명</p>')).fingerprint,
  );
  assert.equal(
    active.bodyVersion,
    Buffer.from(await crypto.subtle.digest('SHA-256', new TextEncoder().encode('2명'))).toString('hex'),
  );
});

test('only in-body portal poster operations can provide image-only notice text', async () => {
  const portal = 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&a=id&p=37765&fn=poster.jpg';
  const other = [
    portal.replace('a=id', 'a=fd'),
    portal.replace('https:', 'http:'),
    portal.replace('.ac.kr/', '.ac.kr.evil.test/'),
    portal.replace('poster.jpg', '..%2fother.jpg'),
    portal + '&a=fd',
    portal.replace('poster.jpg', 'file.pdf'),
    'https://static.example.org/picture.jpg',
  ];
  const html = `<img src="${portal.replace('37765', '1')}"><div class="bc-s-post-ctnt-area"><a href="${portal}"></a>${[...other, portal, portal].map((url) => `<img src="${url.replaceAll('&', '&amp;')}">`).join('')}</div>`;
  const result = await readNoticeSource(notice, reader(detail({ content: html })));
  assert.deepEqual(result.posters, [portal]);
  const changed = await readNoticeSource(notice, reader(detail({ content: html.replaceAll('37765', '37766') })));
  assert.notEqual(result.fingerprint, changed.fingerprint);
  const text = await readNoticeSource(
    notice,
    reader(detail({ content: `<p>학교에서 1월 4일 교육을 엽니다.</p><img src="${portal}">` })),
  );
  assert.deepEqual(text.posters, []);
  for (const url of other)
    await assert.rejects(
      loadImage(url, async () => assert.fail('no fetch')),
      /POSTER_SOURCE/,
    );
  for (const [response, reason] of [
    [new Response(null, { status: 302, headers: { location: portal } }), /POSTER_HTTP_302/],
    [new Response('<html>Sign in</html>', { headers: { 'content-type': 'image/jpeg' } }), /POSTER_SIGNATURE/],
    [new Response(new Uint8Array(2_500_001), { headers: { 'content-type': 'image/png' } }), /POSTER_SIZE/],
  ] as const) {
    await assert.rejects(loadImage(portal, (async () => response) as typeof fetch), reason);
  }
});

test('six-page academic posters retain reading order; an unreadable page cannot become fabricated text', async () => {
  const pages = Array.from(
    { length: 6 },
    (_, i) => `https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=16&a=id&p=12&fn=page${i}.png`,
  );
  const output = await transcribePosters(
    pages,
    async (prompt) => {
      const page = pages.indexOf(prompt.poster!);
      return JSON.stringify({ lines: [`서류 제출 ${page}`, '서명 필요'] });
    },
    () => assert.fail('no upstream usage'),
  );
  assert.deepEqual(
    output,
    pages.map((_, i) => `서류 제출 ${i}\n서명 필요`),
  );
  await assert.rejects(
    transcribePosters(
      pages,
      async () => '{"lines":[]}',
      () => assert.fail('no upstream usage'),
    ),
    /POSTER_UNREADABLE/,
  );
});

test('standalone content URL follows only static KOIN domain policy and never article links or attachments', async () => {
  const urls: string[] = [];
  const read = (async (url: string | URL | Request) => {
    urls.push(String(url));
    if (urls.length === 1)
      return reply(detail({ content: 'https://static.koreatech.in/articles/content/board_5/22184.txt' }));
    return new Response('<p>추가 모집: 12월 30일</p>', { headers: { 'content-type': 'text/html' } });
  }) as typeof fetch;
  const source = await readNoticeSource(notice, read);
  assert.deepEqual(urls, [
    'https://api.koreatech.in/v2/articles/22184',
    'https://static.koreatech.in/articles/content/board_5/22184.txt',
  ]);
  assert.equal(source.contentText, '추가 모집: 12월 30일');
  const keys = await noticeCacheKeys(source.title, source.html);
  assert.equal(keys.fingerprint, source.fingerprint);
  assert.equal(keys.bodyVersion, source.bodyVersion);
  for (const content of [
    'https://static.koreatech.in.evil.test/page',
    'https://static.koreatech.in@evil.test/page',
    'http://static.koreatech.in/page',
    'https://user:password@static.koreatech.in/page',
    'https://evil.test/page',
    'https://static.koreatech.in/other-page',
    'https://admin.koreatech.in/articles/content/board_5/test.txt',
    'https://static.koreatech.in/articles/content/board_5/foo.txt?secret=test',
    'data:text/html;base64,SGVsbG8=',
  ]) {
    let calls = 0;
    await assert.rejects(
      readNoticeSource(notice, (async () => {
        calls++;
        return reply(detail({ content }));
      }) as typeof fetch),
      /not allowed/,
    );
    assert.equal(calls, 1);
  }
});

test('bounded responses reject redirects, unexpected media, oversize streams, and sanitize provider errors', async () => {
  const redirect = (async () =>
    new Response(null, { status: 302, headers: { location: 'https://evil.test' } })) as typeof fetch;
  await assert.rejects(readNoticeSource(notice, redirect), /unavailable/);
  const spoofed = (async () => {
    const response = reply(detail());
    Object.defineProperty(response, 'url', { value: 'https://evil.test/captured' });
    return response;
  }) as typeof fetch;
  await assert.rejects(readNoticeSource(notice, spoofed), /unavailable/);
  const media = (async () =>
    new Response('<h1>Login</h1>', { headers: { 'content-type': 'text/html' } })) as typeof fetch;
  await assert.rejects(readNoticeSource(notice, media), /unexpected media type/);
  const hugeHeader = (async () =>
    new Response('{}', {
      headers: {
        'content-type': 'application/json',
        'content-length': String(17 * 1024 * 1024),
      },
    })) as typeof fetch;
  await assert.rejects(readNoticeSource(notice, hugeHeader), /size limit/);
  const streaming = (async () =>
    new Response(
      new ReadableStream({
        start(controller) {
          controller.enqueue(new Uint8Array(17 * 1024 * 1024));
          controller.close();
        },
      }),
      { headers: { 'content-type': 'application/json' } },
    )) as typeof fetch;
  await assert.rejects(readNoticeSource(notice, streaming), /within limits/);
  await assert.rejects(
    readNoticeSource(notice, (async () => {
      throw new Error('private token secret');
    }) as typeof fetch),
    (error: Error) => !error.message.includes('secret') && /request failed/.test(error.message),
  );
});

test('large legacy portal scripts do not enter prompt text or fingerprint', async () => {
  const html = `<html><head><script>${'A'.repeat(4_200_000)}</script></head><div class="bc-s-post-ctnt-area"><p>대상: 재학생</p></div></html>`;
  const source = await readNoticeSource(notice, reader(detail({ content: html })));
  assert.equal(source.contentText, '대상: 재학생');
  assert.equal(source.content?.length, 7);
});
