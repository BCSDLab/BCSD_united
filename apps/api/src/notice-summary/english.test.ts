import assert from 'node:assert/strict';
import test from 'node:test';
import { finishEnglish, prepareEnglish, translateEnglish, type EnglishPlan } from './english';

function answer(plan: EnglishPlan, translate: (text: string) => string): string[] {
  return plan.prompts.map((prompt) => JSON.stringify(JSON.parse(prompt.user).texts.map(translate)));
}

test('translates whole Korean blocks, title, summary and link labels without exposing portal chrome or raw HTML', () => {
  const plan = prepareEnglish(
    '장학금 안내',
    '<html><head><title>비밀 헤더</title><script>secretCredential()</script></head><body>' +
      '<header>사이트 메뉴</header><p>바깥 공지</p><div class="bc-s-post-ctnt-area">' +
      '<p>신청 기간: 2026-12-30 ~ 2027-01-05. <strong>꼭 신청</strong> ' +
      '<a href="https://school.example/apply?x=1&amp;y=2">신청 링크</a></p>' +
      '<ul><li>장학금 10만 원</li></ul><table><tr><th>장소</th><td>학생회관</td></tr></table>' +
      '</div></body></html>',
    [{ icon: 'NOTICE', text: '장학금 10만 원' }],
  );
  const stored = JSON.stringify(plan);
  assert.doesNotMatch(stored, /secretCredential|비밀 헤더|사이트 메뉴|바깥 공지|<strong>|<script/);
  assert.ok(plan.prompts.length);
  assert.ok(plan.prompts.every((prompt) => prompt.maxTokens <= 8192));
  assert.deepEqual(structuredClone(plan), plan);
  const translated = finishEnglish(
    JSON.parse(stored),
    answer(plan, (source) =>
      source
        .replace('장학금 안내', 'Scholarship notice')
        .replace('신청 기간', 'Application period')
        .replace('꼭 신청', 'please apply')
        .replace('신청 링크', 'application link')
        .replace('장학금 10만 원', 'Scholarship of 100,000 won')
        .replace('장소', 'Location')
        .replace('학생회관', 'Student Center'),
    ),
  );
  assert.equal(translated.title, 'Scholarship notice');
  assert.deepEqual(translated.items, [{ icon: 'NOTICE', text: 'Scholarship of 100,000 won' }]);
  assert.match(
    translated.content,
    /<p>Application period: 2026-12-30 ~ 2027-01-05\. please apply <a href="https:\/\/school\.example\/apply\?x=1&amp;y=2" rel="noopener noreferrer">application link<\/a><\/p>/,
  );
  assert.match(translated.content, /<ul><li>Scholarship of 100,000 won<\/li><\/ul>/);
  assert.match(
    translated.content,
    /<table><tbody><tr><th>Location<\/th><td>Student Center<\/td><\/tr><\/tbody><\/table>/,
  );
});

test('retains original safe images and links while discarding base64, scripts, events, CSS and unsafe URLs', () => {
  const plan = prepareEnglish(
    '사진 안내',
    '<div class="bc-s-post-ctnt-area"><style>.x{background:url(secret)}</style>' +
      '<script>window.secret="raw script"</script><template>비밀</template>' +
      '<p class="secret" style="color:red" onclick="evil()">' +
      '<a href="javascript:alert(1)">위험 링크</a>' +
      '<a href="https://example.org/original" onclick="evil()"><span>안전 링크</span></a>' +
      '<a href="mailto:office@example.org">메일</a><a href="tel:010-1234-5678">전화</a>' +
      '<img src="data:image/png;base64,QUJDREVGRw==" alt="숨긴 그림">' +
      '<img src="http://example.org/insecure.png"><img src="https://example.org/chart.png" alt="공고 표" style="position:fixed">' +
      '</p></div>',
    [],
  );
  const stored = JSON.stringify(plan);
  assert.doesNotMatch(
    stored,
    /QUJDREVGRw|window\.secret|raw script|onclick|javascript:|position:fixed|insecure\.png|숨긴 그림|secret\)/,
  );
  const result = finishEnglish(
    plan,
    answer(plan, (text) =>
      text
        .replace('사진 안내', 'Image notice')
        .replace('위험 링크', 'unsafe link')
        .replace('안전 링크', 'safe link')
        .replace('메일', 'email')
        .replace('전화', 'phone')
        .replace('공고 표', 'announcement chart'),
    ),
  );
  assert.equal(result.title, 'Image notice');
  assert.match(result.content, /<img src="https:\/\/example.org\/chart.png" alt="announcement chart">/);
  assert.match(result.content, /<a href="https:\/\/example.org\/original" rel="noopener noreferrer">safe link<\/a>/);
  assert.match(result.content, /<a href="mailto:office@example.org" rel="noopener noreferrer">email<\/a>/);
  assert.match(result.content, /<a href="tel:010-1234-5678" rel="noopener noreferrer">phone<\/a>/);
  assert.doesNotMatch(result.content, /href="javascript|base64|<script|style=|onclick=/);
});

test('withdrawn text and posters do not become current requirements in the English edition', () => {
  const plan = prepareEnglish(
    'Update',
    '<p><del><s>기존 조건</s></del><s>이전 조건</s>Open to everyone</p><a href="/form">Form<del><img src="https://school.test/old.png"></del></a>',
    [],
  );
  const result = finishEnglish(
    plan,
    answer(plan, (text) => text.replace('기존 조건', 'Old condition').replace('이전 조건', 'Previous condition')),
  );
  assert.match(result.content, /<del>Old condition<\/del><del>Previous condition<\/del>Open to everyone/);
  assert.doesNotMatch(result.content, /조건|old\.png/);
});

test('title-only image notices translate title and keep the original image even without summary items', () => {
  const plan = prepareEnglish(
    '행사 포스터',
    '<p><img src="https://notice.example/poster.jpg" alt="행사 안내"></p>',
    [],
  );
  const result = finishEnglish(
    plan,
    answer(plan, (text) => text.replace('행사 포스터', 'Event poster').replace('행사 안내', 'Event details')),
  );
  assert.equal(result.title, 'Event poster');
  assert.equal(result.content, '<p><img src="https://notice.example/poster.jpg" alt="Event details"></p>');
  assert.deepEqual(result.items, []);
});

test('already-English announcements bypass model and retain only safe text and structure', () => {
  const plan = prepareEnglish('Registration open', '<p>Apply at <a href="/apply">this link</a> by Jan 7.</p>', []);
  assert.deepEqual(plan.prompts, []);
  assert.deepEqual(finishEnglish(plan, []), {
    title: 'Registration open',
    content: '<p>Apply at <a href="/apply" rel="noopener noreferrer">this link</a> by Jan 7.</p>',
    items: [],
  });
});

test('long announcements split into bounded ordered chunks with no dropped text', () => {
  const source = Array.from({ length: 1500 }, (_, index) => `공지 ${index} 일정.`).join(' ');
  const plan = prepareEnglish('긴 공지', `<p>${source}</p>`, []);
  assert.ok(plan.prompts.length > 1);
  for (const prompt of plan.prompts) {
    assert.ok(prompt.maxTokens <= 8192);
    assert.ok(JSON.parse(prompt.user).texts.join('').length <= 3600);
    assert.ok(JSON.parse(prompt.user).texts.every((text: string) => text.length <= 1800));
  }
  const result = finishEnglish(
    plan,
    answer(plan, (text) =>
      text.replaceAll('긴 공지', 'Long notice').replaceAll('공지', 'Notice').replaceAll('일정', 'schedule'),
    ),
  );
  assert.equal(result.title, 'Long notice');
  assert.equal((result.content.match(/Notice/g) ?? []).length, 1500);
  assert.match(result.content, /Notice 0 schedule/);
  assert.match(result.content, /Notice 1499 schedule/);
});

test('malformed model output, omissions, changed markers and retained Korean fail by safe category', () => {
  const plan = prepareEnglish(
    '연락 안내',
    '<p>신청 <a href="https://school.example/apply">여기</a> office@example.org 010-1234-5678</p>',
    [],
  );
  const originals = plan.prompts.map((prompt) => JSON.parse(prompt.user).texts as string[]);
  const answers = answer(plan, (text) =>
    text.replace('연락 안내', 'Contact notice').replace('신청', 'Apply').replace('여기', 'here'),
  );
  assert.equal(finishEnglish(plan, answers).title, 'Contact notice');
  assert.throws(() => finishEnglish(plan, []), /invalid: answer-count/);
  assert.throws(() => finishEnglish(plan, ['not json']), /invalid: json/);
  assert.throws(() => finishEnglish(plan, ['{"translations":[]}']), /invalid: shape/);
  assert.throws(() => finishEnglish(plan, [JSON.stringify(['only one'])]), /invalid: entry-count/);
  assert.throws(() => finishEnglish(plan, [answers[0] + '\nDone!']), /invalid: json/);
  assert.throws(
    () => finishEnglish(plan, [JSON.stringify(originals[0]!.map((text) => text.replace('[[LINK_0]]', '')))]),
    /invalid: marker/,
  );
  assert.throws(() => finishEnglish(plan, [JSON.stringify(originals[0])]), /invalid: non-english/);
  assert.doesNotMatch(plan.prompts[0]!.user, /office@example.org|010-1234-5678/);
  assert.match(finishEnglish(plan, answers).content, /office@example.org 010-1234-5678/);
  assert.throws(() => finishEnglish(plan, [answers[0]!.replace('[[LINK_1]]', '[[LINK_9]]')]), /invalid: marker/);
  assert.throws(() => prepareEnglish('공지', '<p>[[LINK_0]]</p>', []), /invalid: source/);
  assert.throws(() => prepareEnglish('공지', '<p>data:image/png;base64,QUJD</p>', []), /invalid: source/);
});

test('visible URL placeholders preserve punctuation before Korean particles without sending addresses to the model', () => {
  const plan = prepareEnglish('링크 안내', '<p>신청 주소(https://forms.gle/abc)로 접속하세요.</p>', []);
  assert.doesNotMatch(plan.prompts.map((prompt) => prompt.user).join(''), /forms\.gle/);
  const result = finishEnglish(
    plan,
    answer(plan, (text) =>
      text
        .replace('링크 안내', 'Link notice')
        .replace('신청 주소', 'Application URL')
        .replace('로 접속하세요', ' to open it'),
    ),
  );
  assert.match(result.content, /Application URL\(https:\/\/forms\.gle\/abc\) to open it/);
});

test('standalone Korean list bullets preserve structure rather than rejecting English from a long notice', async () => {
  const plan = prepareEnglish('Winter notice', '<p>ㅇ 신청 방법<br>ㅇ 신청 기간</p><p>ㅇ 통합지원센터</p>', []);
  let calls = 0;
  const result = await translateEnglish(plan, async (prompt) => {
    calls++;
    const lines = JSON.parse(prompt.user).texts;
    assert.deepEqual(lines, ['• 신청 방법[[LINK_0]]• 신청 기간', '• 통합지원센터']);
    return JSON.stringify(['• How to apply[[LINK_0]]ㅇ Application period', '• Support Center']);
  });
  assert.equal(calls, 1);
  assert.equal(result.content, '<p>• How to apply<br>• Application period</p><p>• Support Center</p>');
});

test('a remaining Korean term is translated once without altering deadlines or trusted link targets', async () => {
  const plan = prepareEnglish(
    '학생 모집',
    '<p>12월 5일까지 신청하세요.</p><p>상세 안내는 <a href="https://example.org/apply">신청처</a>를 참조하세요.</p>',
    [],
  );
  let calls = 0;
  const translated = await translateEnglish(plan, async (prompt) => {
    calls++;
    const { texts, terms } = JSON.parse(prompt.user);
    if (terms) {
      assert.deepEqual(terms, ['모집']);
      return '["recruitment"]';
    }
    if (calls === 1)
      return JSON.stringify([
        'Student 모집',
        'Please apply\nby Dec 5.',
        'Application office',
        'See [[LINK_0]] for details.',
      ]);
    assert.deepEqual(texts, ['학생 모집']);
    return JSON.stringify(['Student 모집']);
  });
  assert.equal(translated.title, 'Student recruitment');
  assert.equal(calls, 3);
  assert.ok(translated.content.includes('Please apply by Dec 5.'));
  assert.ok(
    translated.content.includes('<a href="https://example.org/apply" rel="noopener noreferrer">Application office</a>'),
  );
});

test('a voucher amount cannot turn into a number of recipients; real headcounts and date commas are valid', async () => {
  const plan = prepareEnglish(
    'Awards',
    '<p>설문 참여 학생 중 추첨을 통해 10,000원권을 지급합니다.</p><p>학생 25명을 선발합니다.</p><p>2026년 12월 9일부터 신청하세요.</p>',
    [],
  );
  const guesses = [
    'Ten students will receive 10,000-won vouchers.',
    'Twenty-five students will be selected.',
    'Starting December 9, 2026, applicants may register.',
  ];
  assert.throws(() => finishEnglish(plan, [JSON.stringify(guesses)]), /invalid: headcount/);
  const result = await translateEnglish(plan, async (prompt) => {
    if (JSON.parse(prompt.user).texts.length === 3) return JSON.stringify(guesses);
    return JSON.stringify(['Survey participants will be entered into a drawing for a 10,000-won voucher.']);
  });
  assert.match(result.content, /drawing for a 10,000-won voucher/);
  assert.match(result.content, /Twenty-five students/);
  assert.doesNotMatch(result.content, /Ten students/);
});

test('whole JSON fences are accepted, but model markup and injection text stay inert', () => {
  const plan = prepareEnglish('제목', '<p>내용</p>', []);
  const translated = JSON.stringify(['Title <script>alert(1)</script>', 'Content </p><script>alert(1)</script>']);
  const result = finishEnglish(plan, [`\`\`\`json\n${translated}\n\`\`\``]);
  assert.equal(finishEnglish(plan, [JSON.stringify({ texts: JSON.parse(translated) })]).title, result.title);
  assert.equal(result.title, 'Title <script>alert(1)</script>');
  assert.equal(result.content, '<p>Content &lt;/p&gt;&lt;script&gt;alert(1)&lt;/script&gt;</p>');
  assert.throws(() => finishEnglish(plan, [`Here is JSON:\n\`\`\`json\n${translated}\n\`\`\``]), /invalid: json/);
});
