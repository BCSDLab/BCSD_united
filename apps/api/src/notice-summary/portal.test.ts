import assert from 'node:assert/strict';
import test from 'node:test';
import { isPortalBoard, portalPostNumber, readPortalViews } from './portal';

const base = 'https://portal.koreatech.ac.kr/ctt/bb/bulletin';
const article = (b: number, p: number) => `${base}?b=${b}&ls=60&ln=1&dm=r&p=${p}`;
const row = (
  post: number,
  day: string,
  hit: string,
  title: string,
  options: { board?: number; pinned?: boolean; url?: string; seq?: string; visits?: boolean } = {},
) => `<tr data-name="post_list" class="${options.pinned ? 'bc-s-post-notice' : ''}" data-url="${options.url ?? `/ctt/bb/bulletin?b=${options.board ?? 14}&amp;ls=50&amp;ln=1&amp;dm=r&amp;p=${post}`}">
  <td class="bc-s-post_seq">${options.seq ?? post}</td>
  <td class="bc-s-title"><div><img src="/notice.gif"></div><div><span title="${title}">${title}</span></div></td>
  <td class="bc-s-cre_dt">${day}</td>
  ${options.visits === false ? '' : `<td class="bc-s-visit_cnt">${hit}</td>`}
</tr>`;
const page = (rows: string, board = 14, current = 1, hasNext = false) => `<html><body>
  <div class="mobile"><span id="post_seq">999</span><span id="visit_cnt">99999</span></div>
  <table id="boardTypeList" class="bc-s-tbllist"><thead><tr><th class="bc-s-post_seq">글번호</th></tr></thead>
  <tbody>${rows}</tbody></table>
  <div class="bc-s-pageidx">${hasNext ? `<a href="/ctt/bb/bulletin?b=${board}&amp;ls=50&amp;ln=${current + 1}&amp;dm=m">${current + 1}</a>` : ''}</div>
</body></html>`;
const html = (body: string, status = 200, headers: HeadersInit = {}) =>
  new Response(body, { status, headers: { 'content-type': 'text/html; charset=utf-8', ...headers } });

test('only confirmed anonymous Awoounri boards and their unambiguous HTTPS KOIN URLs map to post numbers', () => {
  for (const [koin, portal] of [
    [5, 14],
    [6, 15],
    [7, 16],
  ]) {
    assert.equal(isPortalBoard(koin), true);
    assert.equal(portalPostNumber(koin, article(portal, 37787)), 37787);
  }
  for (const board of [4, 8, 9, 12, 13, -1, 5.5]) {
    assert.equal(isPortalBoard(board), false);
    assert.equal(portalPostNumber(board, article(14, 37787)), null);
  }
  for (const invalid of [
    null,
    37787,
    'http://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&dm=r&p=37787',
    'https://portal.koreatech.ac.kr.evil.test/ctt/bb/bulletin?b=14&dm=r&p=37787',
    'https://user@portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&dm=r&p=37787',
    ' https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&dm=r&p=37787',
    'https://portal.koreatech.ac.kr/ctt/bb/../bb/bulletin?b=14&dm=r&p=37787',
    'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=15&dm=r&p=37787',
    `${base}?b=14&dm=m&p=37787`,
    `${base}?b=14&dm=r&p=0`,
    `${base}?b=14&dm=r&p=-1`,
    `${base}?b=14&dm=r&p=9007199254740992`,
    `${base}?b=14&b=14&dm=r&p=37787`,
    `${base}?b=14&dm=r&p=37787&p=37788`,
    `${base}?b=14&dm=r&p=37787&redirect=https://evil.test`,
    `${base}?b=14&dm=r&p=37787#fragment`,
    `${base}/other?b=14&dm=r&p=37787`,
  ])
    assert.equal(portalPostNumber(5, invalid), null, String(invalid));
});

test('desktop listing reads the exact local posting day across pages, past older pinned notices', async () => {
  const fetched: string[] = [];
  const pages = [
    page(
      row(37000, '2026-11-01', '3,001', '고정 공지', { pinned: true }) +
        row(37790, '2027-01-01', '5', '다음날 글') +
        row(37787, '2026-12-31', '1,234', '장학금 &amp; 연구  안내'),
      14,
      1,
      true,
    ),
    page(row(37786, '2026-12-31', '0', '오늘 새 글') + row(37785, '2026-12-30', '30', '어제 글'), 14, 2, true),
  ];
  const read = (async (url: string | URL | Request, init?: RequestInit) => {
    fetched.push(String(url));
    assert.equal(init?.redirect, 'manual');
    assert.equal(init?.headers, undefined);
    assert.ok(init?.signal);
    return html(pages[fetched.length - 1]);
  }) as typeof fetch;
  const result = await readPortalViews(5, '2026-12-31', read);
  assert.deepEqual(fetched, [`${base}?b=14&ls=50&ln=1`, `${base}?b=14&ls=50&ln=2`]);
  assert.deepEqual(
    [...result],
    [
      [37787, { title: '장학금 & 연구 안내', hit: 1234 }],
      [37786, { title: '오늘 새 글', hit: 0 }],
    ],
  );
});

test('malformed and conflicting rows are excluded without supplying KOIN hit counters', async () => {
  const rows =
    row(1, '2026-12-31', '2', '첫 버전') +
    row(1, '2026-12-31', '3', '충돌 버전') +
    row(2, '2026-12-31', '', '누락', { visits: false }) +
    row(3, '2026-12-31', '1,23', '잘못된 조회수') +
    row(4, '2026-12-31', '7', '잘못된 번호', { seq: '8' }) +
    row(5, '2026-12-31', '8', '다른 게시판', { board: 15 }) +
    row(6, '2026-02-30', '9', '잘못된 날짜') +
    row(7, '2026-12-31', '10', '링크 없는 글', { url: '' }) +
    row(8, '2026-12-31', '11', '정상 &amp; 유효') +
    row(8, '2026-12-31', '11', '정상 &amp; 유효') +
    row(9, '2026-12-31', '12', '오늘') +
    row(9, '2026-12-30', '12', '어제');
  const result = await readPortalViews(5, '2026-12-31', (async () => html(page(rows))) as typeof fetch);
  assert.deepEqual([...result], [[8, { title: '정상 & 유효', hit: 11 }]]);
});

test('empty day differs from failed transport, login response, redirect and malformed input', async () => {
  const empty = await readPortalViews(6, '2026-12-31', (async () => html(page('', 15))) as typeof fetch);
  assert.equal(empty.size, 0);
  await assert.rejects(readPortalViews(12, '2026-12-31', (async () => html(page(''))) as typeof fetch), /Invalid/);
  await assert.rejects(readPortalViews(5, '2026-02-30', (async () => html(page(''))) as typeof fetch), /Invalid/);
  await assert.rejects(
    readPortalViews(5, '2026-12-31', (async () => {
      throw new Error('private transport details');
    }) as typeof fetch),
    /Portal listing request failed/,
  );
  await assert.rejects(
    readPortalViews(5, '2026-12-31', (async () =>
      html('<script>window.location.href="/login"</script>')) as typeof fetch),
    /Portal listing unavailable/,
  );
  await assert.rejects(readPortalViews(5, '2026-12-31', (async () => html('', 302)) as typeof fetch), /unavailable/);
  await assert.rejects(
    readPortalViews(5, '2026-12-31', (async () =>
      html(page(''), 200, { 'content-length': '1048577' })) as typeof fetch),
    /size limit/,
  );
});

test('a continuing listing cannot silently truncate at its page bound', async () => {
  let calls = 0;
  await assert.rejects(
    readPortalViews(7, '2026-12-31', (async () => {
      calls++;
      return html(page(row(1500 - calls, '2027-01-01', '4', '미래', { board: 16 }), 16, calls, true));
    }) as typeof fetch),
    /page limit/,
  );
  assert.equal(calls, 20);
});
