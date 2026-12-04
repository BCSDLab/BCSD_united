import assert from 'node:assert/strict';
import test from 'node:test';
import { catalogTtl } from '@api/koin-db/public-catalog';

const noon = new Date('2026-06-01T12:00:00+09:00');
function ttl(path: string, now = noon): number {
  return catalogTtl(new URL(path, 'https://unit.test'), now);
}

test('only the non-ordering shop catalog and viewer-independent club reads can be reused', () => {
  for (const path of [
    '/shops/categories',
    '/shops/5/summary',
    '/shops/5/menus',
    '/shops/5/menus/91',
    '/shops/5/menus/categories',
    '/shops/5/reviews/12',
    '/shops/reviews/reports/categories',
    '/clubs/categories',
    '/clubs/12/qna',
  ])
    assert.ok(ttl(path) > 0, path);

  for (const path of [
    '/shops',
    '/shops/count',
    '/v2/shops',
    '/v3/shops?filter=OPEN',
    '/shops/5',
    '/v2/shops/5',
    '/order/shops',
    '/order/shop/5/menus',
    '/owner/shops',
    '/shops/5/reviews',
    '/shops/5/reviews/me',
    '/shops/search/related/test',
    '/v2/shops/search/related?keyword=test',
    '/shops/5/call-notification',
    '/clubs/12',
    '/clubs/hot',
    '/clubs',
    '/clubs?isRecruiting=true',
    '/clubs/12/recruitment',
    '/clubs/12/events',
    '/clubs/12/event/3',
    '/clubs/12/like',
    '/clubs/search/related?query=test',
    '/team-recruitments/7',
    '/team-recruitments/me/created',
    '/team-recruitments/7/applications',
    '/team-recruitment-profiles/me',
    '/clubs/12/qna?userId=2',
    '/shops/05/menus',
    '/shops/5/menus/2147483648',
    '/shops/-1/summary',
    '/shops/5/menus/1/',
    '/shops/categories?token=x',
  ])
    assert.equal(ttl(path), 0, path);
});

test('KST midnight expires daily shop events and recruitment D-days, not menu records', () => {
  const near = new Date('2026-07-01T14:59:55.600Z');
  const last = new Date('2026-07-01T14:59:59.600Z');
  const next = new Date('2026-07-01T15:00:00Z');
  for (const path of ['/shops/events', '/shops/5/events', '/shops/events/count', '/team-recruitments']) {
    assert.equal(ttl(path, near), 4, path);
    assert.equal(ttl(path, last), 0, path);
    assert.ok(ttl(path, next) > 4, path);
  }
  assert.ok(ttl('/shops/5/menus', last) > 0);
});

test('team recruitment permits bounded Java browse filters, never search text or ambiguous filters', () => {
  const path = '/team-recruitments?';
  for (const query of [
    'status=RECRUITING&sort=DEADLINE_ASC&page=2&limit=50&meetingType=MIXED',
    'categories=PROJECT&categories=STUDY',
    'categories=PROJECT%2CSTUDY',
  ])
    assert.ok(ttl(path + query) > 0, query);
  for (const query of [
    'keyword=private',
    'userId=5',
    'meeting_type=ONLINE',
    'meetingType=ALL',
    'sort=LATEST',
    'status=CLOSED&status=ALL',
    'categories=OTHER&categories=OTHER',
    'categories=INVALID',
    'categories=STUDY,PROJECT&categories=CONTEST',
    'categories=constructor',
    'limit=51',
    'page=0',
    'page=100000',
    'limit=1e1',
    '&&',
  ])
    assert.equal(ttl(path + query), 0, query);
});
