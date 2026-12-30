import { test } from 'node:test';
import assert from 'node:assert/strict';
import { receipt } from './contract';
import { monthlyNotices, processNotice, snapshot } from './jobs';

const job = {
  id: 50,
  boardId: 5,
  title: '교육 신청',
  registeredAt: '2026-12-30',
  hit: 321,
  runId: crypto.randomUUID(),
};
const source = async () => ({
  articleId: 50,
  title: job.title,
  registeredAt: job.registeredAt,
  updatedAt: null,
  author: null,
  content: null,
  attachments: [],
  contentText: '생활관에서 학생 안전 교육을 진행합니다. 수강하려는 학생은 학교 홈페이지에서 신청해 주세요.',
  attachmentTexts: [],
  hasTemporaryAttachmentFailure: false,
  fingerprint: 'd'.repeat(64),
});
const use = { inputTokens: 1200, outputTokens: 300, cachedInputTokens: 100, totalTokens: 1500 };

test('causal horizon includes a second page of new notices even after midnight and de-duplicates overlaps', async () => {
  const prior = { ...job, updatedAt: '2026-12-29 14:00:00', registeredAt: '2026-12-29' };
  const { rows } = await snapshot(42, Date.parse('2026-12-29T15:00:00Z'), async (page) => ({
    notices: (page === 1 ? [50, 49, 48, 47, 46] : [46, 45, 44, 43, 42, 41]).map((id) => ({ ...prior, id })),
    hasMore: true,
  }));
  assert.deepEqual(
    rows.map((r) => r.id),
    [50, 49, 48, 47, 46, 45, 44, 43],
  );
});

test('bootstrap fills five public notices even when a filtered first page contains only two old rows', async () => {
  const result = await snapshot(0, Date.parse('2026-12-31T00:00:00Z'), async (page) => ({
    notices: (page === 1 ? [7, 6] : [5, 4, 3, 2, 1]).map((id) => ({ ...job, id, updatedAt: '2026-12-30' })),
    hasMore: true,
  }));
  assert.deepEqual(
    result.rows.map((row) => row.id),
    [7, 6, 5, 4, 3],
  );
  assert.equal(result.nextPage, null);
});

test('the existing validation and reduction pipeline meters every call, including a failed refinement', async () => {
  let calls = 0;
  const result = await processNotice(job, await source(), async (_prompt, record) => {
    record(use);
    if (++calls === 2) throw new Error('provider failure with private text');
    return JSON.stringify({ items: Array(4).fill({ icon_key: 'NOTICE', text: '교육을 실시합니다.' }) });
  });
  assert.equal(result.status, 'FAILED');
  assert.deepEqual(result.usage, [use, use]);
  assert.doesNotMatch(JSON.stringify(result), /private text/);
  const ok = await processNotice(job, await source(), async (_prompt, record) => {
    record(use);
    return JSON.stringify({
      items: [{ icon_key: 'ACTION', text: '안전 교육을 수강하려는 학생은 학교 홈페이지에서 신청합니다.' }],
    });
  });
  assert.equal(receipt.parse(ok).items[0]?.text, '안전 교육을 수강하려는 학생은 학교 홈페이지에서 신청합니다.');
  assert.equal(ok.usage.length, 1);
});

test('missing or changed source and image-only notices cannot produce misleading summaries', async () => {
  const empty = await processNotice(job, { ...(await source()), contentText: '' }, async () =>
    assert.fail('empty inference'),
  );
  assert.equal(empty.status, 'SKIPPED');
  assert.equal(empty.usage.length, 0);
  const changed = await processNotice(job, { ...(await source()), title: '정정' }, async () =>
    assert.fail('changed inference'),
  );
  assert.equal(changed.failure, 'SOURCE');
  assert.equal(changed.items.length, 0);
});

test('an explicit month includes the last calendar day once without earlier or later notices', async () => {
  const entries = ['2027-01-01', '2026-12-31', '2026-12-01', '2026-11-30'].map((registeredAt, id) => ({
    ...job,
    id: id + 1,
    registeredAt,
    updatedAt: registeredAt,
  }));
  const result = await monthlyNotices('2026-12', async (page) => ({
    notices: page === 1 ? entries.slice(0, 2) : entries.slice(1),
    hasMore: true,
  }));
  assert.deepEqual(
    result.map((r) => r.id),
    [2, 3],
  );
});
