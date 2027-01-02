import test from 'node:test';
import assert from 'node:assert/strict';
import { listUrl, detailUrl, parseList, parseDetail, postVisibility } from '../src/portal.ts';

const titles = { 5: '일반공지사항', 6: '장학공지사항', 7: '학사공지사항' };
const bulletin = { 5: 14, 6: 15, 7: 16 };
const origin = 'https://portal.koreatech.ac.kr/ctt/bb/bulletin';
const wrap = (boardId, body) => `<html><head><title>${titles[boardId]}</title></head><body>${body}</body></html>`;
const row = (boardId, post, options = {}) => {
  const { hit = '1,234', date = '2026-12-31', pinned = false, urlBoard = bulletin[boardId] } = options;
  return `<tr data-name="post_list" class="${pinned ? 'bc-s-post-notice' : ''}" data-url="/ctt/bb/bulletin?b=${urlBoard}&amp;ls=60&amp;ln=1&amp;dm=r&amp;p=${post}">
    <td class="bc-s-post_seq">${post}</td><td class="bc-s-prefix">일반공지</td><td class="bc-s-title"><span title="한글 공지">한글 공지</span></td>
    <td class="bc-s-cre_dt">${date}</td><td class="bc-s-cre_user_name">학생지원팀</td><td class="bc-s-visit_cnt">${hit}</td></tr>`;
};
const list = (boardId, rows) =>
  wrap(
    boardId,
    `<table id="boardTypeList"><thead><tr><th>글번호</th></tr></thead><tbody>${rows.join('')}</tbody></table>`,
  );
const sixty = (boardId) => Array.from({ length: 60 }, (_, i) => row(boardId, 2400 - i));
const detail = (boardId, post, options = {}) => {
  const {
    body = '<p>한글 본문 <strong>표</strong></p>',
    attachment = '',
    identity = detailUrl(boardId, post),
    title = '[일반공지] 한글 제목',
    hit = '2,345',
    date = '2026-12-31 17:22:39',
  } = options;
  return wrap(
    boardId,
    `<input type="hidden" id="postViewUrl" value="${identity.replaceAll('&', '&amp;')}">
    <table class="kut-board-title-table"><thead><tr><th>${title}</th></tr></thead><tbody><tr>
    <th>작성자</th><td>대외협력팀</td><th>작성일</th><td>${date}</td><th>조회수</th><td>${hit}</td></tr></tbody></table>
    <div class="bc-s-post-ctnt-area">${body}</div>${attachment}`,
  );
};

test('public board URLs are canonical and scoped to only three boards', () => {
  for (const boardId of [5, 6, 7]) {
    assert.equal(listUrl(boardId), `${origin}?b=${bulletin[boardId]}&ls=60&dm=m`);
    assert.equal(detailUrl(boardId, 2400), `${origin}?b=${bulletin[boardId]}&ls=60&ln=1&dm=r&p=2400`);
    assert.deepEqual(parseList(boardId, list(boardId, sixty(boardId)))[0], {
      post: 2400,
      hit: 1234,
      date: '2026-12-31',
    });
  }
  assert.throws(() => listUrl(8));
  assert.throws(() => detailUrl(5, 0));
});

test('list includes pinned posts, deduplicates identical rows, rejects missing/conflicting rows', () => {
  const rows = sixty(5);
  const pinned = row(5, 2400, { pinned: true });
  assert.equal(parseList(5, list(5, [pinned, ...rows.slice(1)])).length, 60);
  const parsed = parseList(5, list(5, [pinned, ...rows]));
  assert.equal(parsed.length, 60);
  assert.equal(parsed[0].post, 2400);
  assert.throws(() => parseList(5, list(5, [pinned, rows[0], ...rows])), /Conflicting/);
  assert.equal(parseList(5, list(5, rows).replaceAll('/ctt/bb/bulletin?', '?'))[0].post, 2400);
  assert.throws(() => parseList(5, list(5, rows.slice(0, 59))), /Incomplete/);
  assert.throws(() => parseList(5, list(5, [row(5, 2400, { pinned: true, hit: '99' }), ...rows])), /Conflicting/);
  assert.throws(
    () =>
      parseList(
        5,
        list(5, [row(5, 2400, { pinned: true }).replace('>한글 공지</span>', '>다른 공지</span>'), ...rows]),
      ),
    /Conflicting/,
  );
  assert.throws(() => parseList(5, list(5, rows).replace('</tbody>', '')), /Incomplete/);
  assert.throws(() => parseList(5, list(5, [row(5, 2400, { pinned: true, urlBoard: 15 }), ...rows])), /board/);
  assert.throws(() => parseList(5, list(5, [...rows.slice(0, 59), row(5, 2341, { date: '2026-02-30' })])), /date/);
  assert.throws(() => parseList(5, list(5, [...rows.slice(0, 59), row(5, 2341, { hit: '-1' })])), /count/);
  assert.throws(
    () => parseList(5, list(5, [...rows.slice(0, 59), '<tr data-name="post_list"><td>malformed</td></tr>'])),
    /row/,
  );
  assert.throws(() => parseList(5, wrap(5, '<div>로그인</div>')), /element/);
  assert.throws(() => parseList(5, list(6, sixty(6))), /board/);
});

test('a title that only looks like the general board label is preserved on other boards', () => {
  for (const id of [6, 7]) {
    assert.equal(parseDetail(id, 2400, detail(id, 2400, { title: '[일반공지]' })).title, '[일반공지]');
    assert.equal(parseDetail(id, 2400, detail(id, 2400)).title, '한글 제목');
  }
  assert.throws(() => parseDetail(5, 2400, detail(5, 2400, { title: '[일반공지]' })), /Missing portal title/);
});

test('detail keeps Korean metadata, canonical attachments, and readable safe rich HTML', () => {
  const attachment = `<ul id="tx_attach_list"><li><dl><dt class="tx-name"><a href="/ctt/bb/bulletin?b=14&amp;p=2400&amp;a=fd&amp;fs=2">신청서.hwp(29 KB)</a><a href="/ctt/bb/bulletin?b=14&amp;p=2400&amp;a=fd&amp;fs=2">다운로드</a></dt></dl></li></ul>`;
  const body = `<table><tbody><tr><td>한글 &amp; 표</td></tr></tbody></table><img src="data:image/png;base64,AABB" onerror="alert(1)"><img src="/upload/a.png"><a href="javascript:alert(1)" onclick="evil()">안전</a><a href="/help">도움</a><script>alert(1)</script><iframe src="https://bad.example">hidden</iframe>`;
  const result = parseDetail(5, 2400, detail(5, 2400, { body, attachment }));
  assert.deepEqual(
    { title: result.title, author: result.author, hit: result.hit, registeredAt: result.registeredAt },
    { title: '한글 제목', author: '대외협력팀', hit: 2345, registeredAt: '2026-12-31T17:22:39' },
  );
  assert.deepEqual(result.attachments, [{ name: '신청서.hwp(29 KB)', url: `${origin}?b=14&p=2400&a=fd&fs=2` }]);
  assert.ok(result.content.startsWith('<html><head></head><div class="bc-s-post-ctnt-area">'));
  assert.match(result.content, /<table><tbody><tr><td>한글 &amp; 표<\/td>/);
  assert.match(result.content, /src="data:image\/png;base64,AABB"/);
  assert.match(result.content, /src="https:\/\/portal.koreatech.ac.kr\/upload\/a.png"/);
  assert.match(result.content, /<a>안전<\/a>/);
  assert.match(result.content, /href="https:\/\/portal.koreatech.ac.kr\/help"/);
  assert.doesNotMatch(result.content, /onerror|onclick|javascript:|alert\(1\)|iframe|<script/);
  assert.equal(parseDetail(6, 2400, detail(6, 2400, { title: '[교외장학] 지원 안내' })).title, '[교외장학] 지원 안내');
  assert.equal(parseDetail(7, 2400, detail(7, 2400, { hit: '1234', title: '학사 안내' })).hit, 1234);
});

test('collector preserves cancellation semantics instead of turning old applications into active instructions', () => {
  const body = '<p><strike onclick="bad()">지금 신청</strike><s>3명</s><del>내일</del></p>';
  const notice = parseDetail(5, 2400, detail(5, 2400, { body }));
  assert.match(notice.content, /<strike>지금 신청<\/strike><s>3명<\/s><del>내일<\/del>/);
  assert.doesNotMatch(notice.content, /onclick/);
});

test('detail rejects wrong identity and invalid attachment file identity', () => {
  assert.throws(() => parseDetail(5, 2400, detail(5, 2400, { identity: detailUrl(5, 2399) })), /post/);
  assert.throws(() => parseDetail(5, 2400, detail(5, 2400, { identity: detailUrl(6, 2400) })), /board/);
  assert.throws(() => parseDetail(5, 2400, detail(5, 2400, { date: '2026-02-30 12:00:00' })), /date/);
  assert.throws(() => parseDetail(5, 2400, detail(5, 2400, { hit: 'not a number' })), /count/);
  assert.throws(() => parseDetail(5, 2400, detail(5, 2400).replace('</div>', '')), /Incomplete/);
  for (const href of [
    '/ctt/bb/bulletin?b=15&p=2400&a=fd&fs=1',
    '/ctt/bb/bulletin?b=14&p=2399&a=fd&fs=1',
    '/ctt/bb/bulletin?b=14&p=2400&a=fd&fs=0',
    '/ctt/bb/bulletin?b=14&p=2400&a=fd&fs=1&extra=1',
    'https://evil.example/ctt/bb/bulletin?b=14&p=2400&a=fd&fs=1',
  ]) {
    const attachment = `<ul id="tx_attach_list"><li><dt class="tx-name"><a href="${href.replaceAll('&', '&amp;')}">문서.hwp</a></dt></li></ul>`;
    assert.throws(() => parseDetail(5, 2400, detail(5, 2400, { attachment })));
  }
  assert.throws(() =>
    parseDetail(5, 2400, '<html><head><title>로그인</title></head><body>Access is denied</body></html>'),
  );
});

test('relative images, attachments and fragments use the article URL, not the portal root', () => {
  const body = '<a href="#section">목차</a><img src="images/guide.jpg">';
  const attachment =
    '<ul id="tx_attach_list"><li><dt class="tx-name"><a href="?b=14&p=2400&a=fd&fs=3">파일</a></dt></li></ul>';
  const item = parseDetail(5, 2400, detail(5, 2400, { body, attachment }));
  assert.ok(item.content.includes(`${detailUrl(5, 2400).replaceAll('&', '&amp;')}#section`));
  assert.ok(item.content.includes('https://portal.koreatech.ac.kr/ctt/bb/images/guide.jpg'));
  assert.equal(item.attachments[0].url, `${origin}?b=14&p=2400&a=fd&fs=3`);
});

test('the portal denial page must identify the exact historical post and never counts as a removal', () => {
  const html = `<link href="&#x2f;eXPortal&#x2f;ctt&#x2f;css&#x2f;error.css" rel="stylesheet">
    <script>function userAuth(){ var requestUrl = "/ctt/bb/bulletin?b=14&ls=60&ln=1&dm=r&p=37479"; }</script>
    <div id="postReadErrDiv" class="bc-s-poplayout"><h2>권한안내</h2><p class="bc-s-boxgray">Access is denied</p></div>`;
  assert.equal(postVisibility(5, 37479, html), 'restricted');
  assert.throws(() => postVisibility(7, 37479, html));
  assert.throws(() => postVisibility(5, 37480, html));
  assert.throws(() => postVisibility(5, 37479, html.replace('Access is denied', '로그인 필요')));
  assert.equal(parseDetail(7, 2400, detail(7, 2400)).title, '한글 제목');
});

test('withdrawal requires the actual portal unavailable-page wording and structure', () => {
  const unavailable = `<div class="bc-s-poplayout"><h2>페이지 접근 안내</h2><p class="bc-s-boxgray">죄송합니다. 요청하신 페이지는 존재하지 않는 페이지입니다.</p></div>`;
  assert.equal(postVisibility(5, 2400, wrap(5, unavailable)), 'withdrawn');
  assert.equal(postVisibility(5, 2400, detail(5, 2400, { body: unavailable })), 'visible');
  for (const html of [
    '<html><body>Access is denied</body></html>',
    '<html><body><script>location.href="/login"</script></body></html>',
    '<html><body>500 Internal Server Error</body></html>',
    wrap(5, '<p>존재하지 않는 페이지입니다.</p>'),
    wrap(6, unavailable),
    detail(5, 2399),
  ])
    assert.throws(() => postVisibility(5, 2400, html));
});
