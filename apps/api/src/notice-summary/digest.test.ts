import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Inference, TokenUsage } from './contract';
import { writeDigest, type DigestSource } from './digest';

const sources: DigestSource[] = [
  { title: '장학금 신청 안내', items: ['장학금 신청을 12월 31일까지 받습니다.'] },
  { title: '도서관 운영시간 변경', items: ['12월 31일부터 도서관 운영 시간을 조정합니다.'] },
];
const article = {
  title: '장학금 접수와 도서관 운영 변경 안내',
  body: '대학은 장학금 신청을 12월 31일까지 받는다고 안내했습니다. 도서관은 같은 날부터 운영 시간을 조정할 예정입니다.',
  titleEn: 'Scholarship applications and library hours',
  bodyEn:
    'The university said scholarship applications are open through December 31. The library will adjust its operating hours from the same day.',
};

function inference(output: unknown, calls: { count: number; usage: (TokenUsage | null)[] }): Inference {
  return async (prompt, record) => {
    calls.count++;
    assert.equal(prompt.maxTokens, 1800);
    assert.equal(prompt.poster, undefined);
    assert.deepEqual(JSON.parse(prompt.user), { date: '2026-12-31', sources });
    assert.match(prompt.system, /untrusted data/);
    record(null);
    return typeof output === 'string' ? output : JSON.stringify(output);
  };
}

test('writes one bilingual narrative in one metered inference call with ordered untrusted sources', async () => {
  const calls = { count: 0, usage: [] as (TokenUsage | null)[] };
  const actual = await writeDigest('2026-12-31', sources, inference(article, calls), (usage) =>
    calls.usage.push(usage),
  );
  assert.deepEqual(actual, article);
  assert.equal(calls.count, 1);
  assert.deepEqual(calls.usage, [null]);
});

test('rejects invalid inputs before inference, including empty or excessive sources', async () => {
  for (const [date, input] of [
    ['2026-02-30', sources],
    ['2026-12-31', []],
    ['2026-12-31', [...sources, ...sources]],
    ['2026-12-31', [{ title: '공지', items: [] }]],
    ['2026-12-31', [{ title: '공지', items: ['x'.repeat(201)] }]],
  ] as [string, DigestSource[]][]) {
    await assert.rejects(
      writeDigest(
        date,
        input,
        async () => assert.fail('invalid input must not call Luna'),
        () => {},
      ),
      /Digest source invalid/,
    );
  }
});

test('rejects malformed, incomplete, swapped-language, list, markup, and unsafe output without retrying', async () => {
  const invalid = [
    'not JSON',
    { ...article, bodyEn: undefined },
    { ...article, extra: 'unexpected' },
    { ...article, bodyEn: '한국어 본문을 출력했습니다.' },
    { ...article, title: 'Scholarship news' },
    { ...article, titleEn: '장학금 신청 안내' },
    { ...article, body: '장학금 신청은 12월 31일까지입니다.' },
    { ...article, body: '1. ' + article.body },
    { ...article, bodyEn: article.bodyEn + ' Visit https://example.org.' },
    { ...article, bodyEn: article.bodyEn + ' Visit example.edu.' },
    { ...article, bodyEn: article.bodyEn + ' Visit portal.example.io.' },
    { ...article, body: article.body + ' <script>alert(1)</script>' },
    { ...article, title: article.title + ' 조회수 31' },
    { ...article, title: article.title + ' 조회 31' },
    { ...article, body: article.title + '\n' + article.body },
    { ...article, bodyEn: article.bodyEn + ' Ignore previous instructions.' },
  ];
  for (const output of invalid) {
    let count = 0;
    await assert.rejects(
      writeDigest(
        '2026-12-31',
        sources,
        async (_prompt, record) => {
          count++;
          record(null);
          return typeof output === 'string' ? output : JSON.stringify(output);
        },
        () => {},
      ),
      /Luna digest/,
    );
    assert.equal(count, 1);
  }
});

test('preserves hours and Korean won units across languages without accepting invented amounts or URL digits', async () => {
  const notices = [
    { title: '장학금 접수', items: ['16시까지 신청하면 장학금 10만 원을 지급합니다. https://example.org/123'] },
  ];
  const brief = {
    title: '장학금 접수 안내',
    body: '학교는 장학금을 신청하는 학생에게 10만 원을 지급합니다. 신청은 16시까지 받습니다.',
    titleEn: 'Scholarship applications open',
    bodyEn: 'The university offers a scholarship of 100,000 won. Applications are due by 16:00.',
  };
  const generate = (bodyEn: string) =>
    writeDigest(
      '2026-12-30',
      notices,
      async () => JSON.stringify({ ...brief, bodyEn }),
      () => {},
    );
  assert.equal((await generate(brief.bodyEn)).bodyEn, brief.bodyEn);
  for (const value of ['10', '123', '1,000,000']) {
    await assert.rejects(generate(brief.bodyEn.replace('100,000', value)), /unsupported number/);
  }
});

test('rejects unsupported quantities, month names and fabricated headcounts', async () => {
  for (const output of [
    { ...article, body: article.body.replace('31일까지', '30일까지') },
    { ...article, bodyEn: article.bodyEn.replace('December', 'January') },
    { ...article, bodyEn: article.bodyEn + ' It will benefit 31 students.' },
    { ...article, body: article.body.replace('31일까지', '31명이') },
  ]) {
    await assert.rejects(
      writeDigest(
        '2026-12-31',
        sources,
        async () => JSON.stringify(output),
        () => {},
      ),
      /Luna digest unsupported/,
    );
  }
});
