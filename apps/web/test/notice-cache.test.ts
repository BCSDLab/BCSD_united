import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DatabaseSync, type SQLInputValue } from 'node:sqlite';
import test from 'node:test';

import { noticeCacheKeys, noticeSource } from '@koin/notice-source';
import { readNoticeCache } from '../src/api/articles/noticeCache.server';

const version = 'b'.repeat(64);
const fingerprint = 'a'.repeat(64);
const original = {
  id: 42,
  boardId: 5,
  title: '등록금 안내',
  sourceVersion: version,
  bodyVersion: 'd'.repeat(64),
  fingerprint,
  resourceVersion: null,
};

function fixture(t: { after: (callback: () => void) => void }) {
  const sqlite = new DatabaseSync(':memory:');
  t.after(() => sqlite.close());
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0006_notice_summaries.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0007_notice_translations.sql', import.meta.url), 'utf8'));
  sqlite.exec(readFileSync(new URL('../../api/drizzle/0009_notice_daily.sql', import.meta.url), 'utf8'));
  const db = {
    prepare: (sql: string) => ({
      bind: (...values: SQLInputValue[]) => ({ first: async () => sqlite.prepare(sql).get(...values) }),
    }),
  } as unknown as D1Database;
  sqlite
    .prepare(`INSERT INTO notice_summaries
    (article_id,board_id,title,registered_at,hit,listed_at,status,source_fingerprint,summary_json)
    VALUES (42,5,?,'2026-12-30',5,1,'SUCCESS',?,?)`)
    .run(
      original.title,
      fingerprint,
      JSON.stringify([
        { icon: '📣', text: '신청 기간 안내' },
        { icon: '📅', text: '1월 1일 신청' },
      ]),
    );
  sqlite
    .prepare(`INSERT INTO notice_translations
    (article_id,source_version,source_fingerprint,status,title_en,content_en,summary_json)
    VALUES (42,?,?,'SUCCESS','Tuition notice','<p>Apply now</p>',?)`)
    .run(
      version,
      fingerprint,
      JSON.stringify([
        { icon: '📣', text: 'Application window' },
        { icon: '📅', text: 'Apply January 1' },
      ]),
    );
  return { sqlite, db };
}

test('detail uses matching original title, fingerprint and article GET source version; leaves original accessible on stale cache', async (t) => {
  const { sqlite, db } = fixture(t);
  assert.deepEqual(await readNoticeCache(db, original), {
    koreanSummary: [
      { icon: '📣', text: '신청 기간 안내' },
      { icon: '📅', text: '1월 1일 신청' },
    ],
    english: {
      title: 'Tuition notice',
      content: '<p>Apply now</p>',
      summary: [
        { icon: '📣', text: 'Application window' },
        { icon: '📅', text: 'Apply January 1' },
      ],
    },
  });
  assert.equal((await readNoticeCache(db, { ...original, sourceVersion: 'c'.repeat(64) }))?.english, null);
  assert.equal((await readNoticeCache(db, { ...original, sourceVersion: null }))?.english, null);
  assert.equal((await readNoticeCache(db, { ...original, sourceVersion: 'not-a-digest' }))?.english, null);
  assert.equal(await readNoticeCache(db, { ...original, title: '수정된 안내' }), null);
  assert.equal(await readNoticeCache(db, { ...original, boardId: 2 }), null);
  sqlite.prepare('UPDATE notice_translations SET source_fingerprint = ? WHERE article_id = 42').run('d'.repeat(64));
  assert.equal((await readNoticeCache(db, original))?.english, null);
  sqlite
    .prepare('UPDATE notice_translations SET source_fingerprint = ?, status = ? WHERE article_id = 42')
    .run(fingerprint, 'FAILED');
  assert.equal((await readNoticeCache(db, original))?.english, null);
  sqlite.prepare('DELETE FROM notice_translations WHERE article_id = 42').run();
  assert.deepEqual(
    (await readNoticeCache(db, original))?.koreanSummary?.map((item) => item.text),
    ['신청 기간 안내', '1월 1일 신청'],
  );
  assert.equal((await readNoticeCache(db, original))?.english, null);
});

test('a portal script change preserves the English edition, but a changed notice body hides both stale summaries', async (t) => {
  const { db, sqlite } = fixture(t);
  sqlite.prepare('UPDATE notice_translations SET body_version=? WHERE article_id=42').run(original.bodyVersion);
  const recrawled = { ...original, sourceVersion: 'c'.repeat(64) };
  assert.equal((await readNoticeCache(db, recrawled))?.english?.title, 'Tuition notice');
  assert.equal(await readNoticeCache(db, { ...original, fingerprint: 'e'.repeat(64) }), null);
  assert.equal((await readNoticeCache(db, { ...recrawled, sourceVersion: null }))?.english, null);
});

test('포스터만 있는 공지는 수집기의 서식이 바뀌어도 같은 이미지의 OCR 요약만 노출한다', async (t) => {
  const { db, sqlite } = fixture(t);
  const image = 'https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=14&a=id&p=37792&fn=2027%2B%25EA%25B8%2580.png';
  const second = image.replace('2027', 'page2');
  const src = (url: string) => url.replaceAll('&', '&amp;');
  const wrap = (body: string) => `<html><head></head><div class="bc-s-post-ctnt-area">${body}</div></html>`;
  const legacy = wrap(
    `<p style="text-align:center"><img class="txc-image" src="${src(image)}"/></p><img src="${src(second)}"/>`,
  );
  const stored = await noticeSource(original.title, legacy);
  sqlite.prepare('UPDATE notice_summaries SET source_fingerprint=?').run(stored.fingerprint);
  sqlite
    .prepare('UPDATE notice_translations SET source_fingerprint=?, body_version=?, content_en=?')
    .run(stored.fingerprint, stored.bodyVersion, `<img src="${src(image)}"><img src="${src(second)}"><p>Apply now</p>`);
  const read = async (body: string) =>
    readNoticeCache(db, { ...original, ...(await noticeCacheKeys(original.title, wrap(body))) });
  const firstPage = `<p><br></p><p><img src="${src(image)}" class="txc-image"></p>`;
  const lastPage = `<img src="${src(second)}">`;
  const same = await read(`\n    ${firstPage}${lastPage}\n  `);
  assert.equal(same?.koreanSummary?.[1]?.text, '1월 1일 신청');
  assert.equal(same?.english, null);
  for (const changed of [
    lastPage + firstPage,
    firstPage,
    firstPage + lastPage.replace('page2', 'revised'),
    firstPage + lastPage + '<p>접수 마감일이 바뀌었습니다.</p>',
    `<a href="https://example.com">${firstPage}</a>${lastPage}`,
    firstPage + lastPage + '<img src="https://example.com/new.png">',
  ]) {
    assert.equal(await read(changed), null);
  }
});

test('일반 공지는 서식 변경만 허용하고 같은 문구의 링크나 이미지가 바뀌면 이전 요약을 숨긴다', async (t) => {
  const { db, sqlite } = fixture(t);
  const legacy =
    '<p style="text-align: center;">등록금 <a href="https://school.test/apply">신청</a><br/><img src="https://school.test/fee.png"/></p>';
  const source = await noticeSource(original.title, legacy);
  sqlite.prepare('UPDATE notice_summaries SET source_fingerprint=?').run(source.fingerprint);
  sqlite
    .prepare('UPDATE notice_translations SET source_fingerprint=?, body_version=?, content_en=?')
    .run(
      source.fingerprint,
      source.bodyVersion,
      '<p>Tuition <a href="https://school.test/apply">apply</a><br><img src="https://school.test/fee.png"></p>',
    );
  const read = async (html: string) =>
    readNoticeCache(db, { ...original, ...(await noticeCacheKeys(original.title, html)) });
  const current =
    '<p>등록금 <a href="https://school.test/apply">신청</a><br><img src="https://school.test/fee.png"></p>';
  assert.equal((await read(legacy))?.english?.title, 'Tuition notice');
  assert.equal((await read(current))?.koreanSummary?.[0]?.text, '신청 기간 안내');
  assert.equal((await read(current))?.english, null);
  for (const cancelled of ['<del>기존 자격</del>', '<s>기존 자격</s>', '<strike>기존 자격</strike>']) {
    assert.equal(await read(`${current}${cancelled}`), null);
  }
  assert.equal(await read(current.replace('신청', '마감')), null);
  assert.equal(await read(current.replace('/apply', '/closed')), null);
  assert.equal(await read(current.replace('fee.png', 'revised.png')), null);
  assert.equal(await read(current.replace('신청', '<del>신청</del>')), null);
  assert.equal(await read(current.replace('신청', '<s>신청</s>')), null);
  assert.equal(await read(current.replace('<img ', '<img srcset="https://school.test/revised.png 2x" ')), null);
  assert.equal(
    await read(current.replace('<img ', '<picture><source srcset="new.png"><img ').replace('></p>', '></picture></p>')),
    null,
  );
  sqlite.prepare('DELETE FROM notice_translations').run();
  assert.equal(await read(current.replace('신청', '마감')), null);
});

test('image-only notice can show English body without a summary and never displays stale Korean items', async (t) => {
  const { sqlite, db } = fixture(t);
  sqlite.prepare('UPDATE notice_summaries SET status = ?, summary_json = NULL WHERE article_id = 42').run('SKIPPED');
  sqlite.prepare('UPDATE notice_translations SET summary_json = ? WHERE article_id = 42').run('[]');
  assert.deepEqual(await readNoticeCache(db, original), {
    koreanSummary: null,
    english: { title: 'Tuition notice', content: '<p>Apply now</p>', summary: null },
  });
  sqlite
    .prepare('UPDATE notice_summaries SET status = ?, summary_json = ? WHERE article_id = 42')
    .run('WAIT', JSON.stringify([{ icon: '📣', text: 'stale' }]));
  assert.equal((await readNoticeCache(db, original))?.koreanSummary, null);
});
