import assert from 'node:assert/strict';
import test from 'node:test';
import { loginPortal } from '../src/auth.ts';
import { detailUrl, listUrl, parseDetail, parseList, postVisibility } from '../src/job.ts';
import { Rejected } from '../src/source.ts';

const header = { 'Content-Type': 'text/html; charset=utf-8' };

function jobList(rows) {
  return `<table id="tbody_list1"><tbody>${rows
    .map(
      ({ post, date }) =>
        `<tr><td>공지</td><td>제목</td><td>취업팀</td><td>${date}</td><td>0</td><td><a onclick="openw('/Community/Notice/NoticeView.aspx?nnum=${post}')">보기</a></td></tr>`,
    )
    .join('')}</tbody></table>`;
}

function jobDetail(post, { body = '<p>본문</p>', date = '2027-01-01 09:30:00', files = '' } = {}) {
  return `<div id="title">취업 공고 ${post}</div><div id="wuser">취업팀</div><div id="wdate">${date}</div>
    <div id="content">${body}</div>${files}`;
}

test('job notice list reads every page, deduplicates rows and ignores posts before the transition date', () => {
  const rows = [
    ...Array.from({ length: 9 }, (_, index) => ({ post: 100 + index, date: '2027-01-01' })),
    { post: 50, date: '2026-09-27' },
  ];
  const parsed = parseList(jobList([...rows, rows[0]]));
  assert.equal(parsed.length, 9);
  assert.deepEqual(parsed[0], { post: 100, date: '2027-01-01' });
  assert.equal(
    parsed.some((row) => row.post === 50),
    false,
  );
  assert.equal(listUrl(1), 'https://job.koreatech.ac.kr/Community/Notice/NoticeList.aspx?rp=1');
  assert.equal(detailUrl(245), 'https://job.koreatech.ac.kr/Community/Notice/NoticeView.aspx?nnum=245');
  assert.throws(() => listUrl(7), /Invalid job page/);
  assert.throws(
    () =>
      parseList(
        jobList([
          { post: 1, date: '2027-01-01' },
          { post: 1, date: '2026-12-31' },
        ]),
      ),
    /Conflicting/,
  );
});

test('job notice detail keeps content and canonical attachment URLs, and treats an empty body as withdrawn', () => {
  const html = jobDetail(245, {
    files:
      '<ul id="Downloader_fileList"><li><a href="/App/System/Common/DownLoadAction.aspx?fN=OCe%2bX%2fY%3d">공고.pdf</a></li></ul>',
  });
  const parsed = parseDetail(245, html);
  assert.equal(parsed.title, '취업 공고 245');
  assert.equal(parsed.author, '취업팀');
  assert.equal(parsed.registeredAt, '2027-01-01T09:30:00');
  assert.equal(parsed.hit, 0);
  assert.deepEqual(parsed.attachments, [
    { name: '공고.pdf', url: 'https://job.koreatech.ac.kr/App/System/Common/DownLoadAction.aspx?fN=OCe%2bX%2fY%3d' },
  ]);
  assert.equal(parseDetail(245, jobDetail(245, { date: '2027-01-01' })).registeredAt, '2027-01-01T00:00:00');
  assert.match(parseDetail(245, jobDetail(245)).content, /<p>본문<\/p>/);
  assert.throws(
    () =>
      parseDetail(
        245,
        jobDetail(245, {
          files: '<ul id="Downloader_fileList"><li><a href="/other?fN=abc">x</a></li></ul>',
        }),
      ),
    /Wrong job attachment identity/,
  );
  assert.equal(postVisibility(245, jobDetail(245)), 'visible');
  assert.equal(postVisibility(245, jobDetail(245, { body: '' })), 'withdrawn');
});

test('portal login forwards the configured IP and requires the portal and job session cookies', async (t) => {
  const requests = [];
  const expected = {
    PORTAL_ID: 'student',
    PORTAL_PASSWORD: 'secret',
    PORTAL_IP: '203.255.221.0',
  };
  t.mock.method(globalThis, 'fetch', async (input, init) => {
    const url = new URL(input);
    const headers = new Headers(init.headers);
    requests.push({ url, headers });
    if (url.pathname === '/ktp/login/checkLoginId.do')
      return new Response('{"result":"true"}', {
        headers: { 'Content-Type': 'application/json', 'Set-Cookie': 'JSESSIONID=session-1; Path=/; HttpOnly' },
      });
    if (url.pathname === '/ktp/login/checkSecondLoginCert.do')
      return new Response('{"result":"true"}', { headers: { 'Content-Type': 'application/json' } });
    if (url.pathname === '/exsignon/sso/sso_assert.jsp') {
      assert.match(new Headers(init.headers).get('Cookie'), /JSESSIONID=session-1/);
      return new Response('', {
        status: 302,
        headers: {
          Location: 'https://portal.koreatech.ac.kr/ktp/common/main.do',
          'Set-Cookie': 'userEmpno=123; Path=/',
        },
      });
    }
    if (url.hostname === 'tsso.koreatech.ac.kr')
      return new Response(
        `<script>document.cookie="ASP.NET_SessionId=asp-1; path=/"; document.cookie="mauth=mauth-1; path=/"; document.cookie="hn_ck_login=hn-1; path=/";</script>`,
        { headers: header },
      );
    if (url.pathname === '/Main/default.aspx' || url.pathname === '/Career/')
      return new Response('ok', { headers: header });
    return new Response('', { status: 302, headers: { Location: 'https://job.koreatech.ac.kr/Main/default.aspx' } });
  });
  const session = await loginPortal(expected);
  assert.ok(session);
  assert.equal(requests.length >= 6, true);
  for (const request of requests) {
    assert.equal(request.headers.get('X-Forwarded-For'), '203.255.221.0');
    assert.equal(request.headers.get('X-Real-IP'), '203.255.221.0');
  }
  assert.equal(new URL(requests[0].url).searchParams.get('login_pwd'), 'secret');

  t.mock.method(globalThis, 'fetch', async (input) =>
    new URL(input).pathname === '/ktp/login/checkLoginId.do'
      ? new Response('{"result":"false"}', { headers: { 'Content-Type': 'application/json' } })
      : new Response('unexpected'),
  );
  await assert.rejects(() => loginPortal(expected), Rejected);
  await assert.rejects(
    () => loginPortal({ ...expected, PORTAL_IP: 'not-an-ip' }),
    /Portal authentication is not configured/,
  );
});
