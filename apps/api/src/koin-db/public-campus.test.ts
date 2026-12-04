import assert from 'node:assert/strict';
import test from 'node:test';
import { campusCacheBodyAllowed, campusTtl } from '@api/koin-db/public-campus';

const now = new Date('2026-12-03T06:00:00Z');
const ttl = (path: string) => campusTtl(new URL(path, 'https://unit.test'), now);

test('only bounded pages of the public notice boards may share a list response', () => {
  for (const query of ['boardId=4', 'limit=10&page=2&boardId=9', 'boardId=13&limit=50&page=100']) {
    const age = ttl(`/articles?${query}`);
    assert.ok(age > 0 && age <= 30, query);
  }
  for (const query of [
    '',
    'boardId=3',
    'boardId=14',
    'boardId=4&boardId=14',
    'boardId=4&page=1&page=2',
    'boardId=4&page=101',
    'boardId=4&limit=51',
    'boardId=4&page=0',
    'boardId=04',
    'boardId=4&userId=1',
    'boardId=4&&page=1',
    'boardId=4&query=tuition',
  ]) {
    assert.equal(ttl(`/articles?${query}`), 0, query);
  }
});

test('article hits, search tracking and mixed or viewer-specific feeds still reach Java', () => {
  for (const path of [
    '/articles/1?boardId=4',
    '/v2/articles/1',
    '/articles/search?query=tuition',
    '/articles/lost-item',
    '/articles/lost-item/v2',
    '/articles/hot',
    '/articles/hot/keyword?count=5',
  ]) {
    assert.equal(ttl(path), 0, path);
  }
});

test('platform-specific banner releases use only the canonical Java category/platform requests', () => {
  for (const path of ['/banner-categories', ...['WEB', 'ANDROID', 'IOS'].map((p) => `/banners/1?platform=${p}`)]) {
    const age = ttl(path);
    assert.ok(age > 0 && age <= 30, path);
  }
  for (const path of [
    '/banners',
    '/banners/1',
    '/banners/9999999?platform=WEB',
    '/banners/1?platform=DEFAULT',
    '/banners/1?platform=WEB&platform=IOS',
    '/banners/1?platform=WEB&active=false',
    '/banner-categories?admin=1',
  ]) {
    assert.equal(ttl(path), 0, path);
  }
});

test('a deleted land, an unverifiable detail or an unfiltered land list cannot populate the cache', () => {
  const path = '/lands/17';
  assert.ok(ttl(path) > 0 && ttl(path) <= 60);
  assert.equal(campusCacheBodyAllowed(path, { id: 17, is_deleted: false }), true);
  for (const body of [
    null,
    [],
    { id: 17 },
    { id: 17, is_deleted: true },
    { id: 17, is_deleted: 'false' },
    { id: 18, is_deleted: false },
  ]) {
    assert.equal(campusCacheBodyAllowed(path, body), false);
  }
  for (const other of [
    '/lands',
    '/lands/17?includeDeleted=true',
    '/lands/017',
    '/lands/2147483648',
    '/admin/lands/17',
  ]) {
    assert.equal(ttl(other), 0, other);
  }
});
