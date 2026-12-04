import assert from 'node:assert/strict';
import test from 'node:test';
import { referenceTtl } from '@api/koin-db/public-reference';

const now = new Date('2026-12-03T14:58:00.000Z');
const ttl = (path: string, at = now) => referenceTtl(new URL(path, 'https://unit.test'), at);

test('weather expires before the KST hour changes, even at subsecond precision', () => {
  assert.equal(ttl('/weather'), 60);
  assert.equal(ttl('/weather', new Date('2026-12-03T14:59:55.250Z')), 4);
  assert.equal(ttl('/weather', new Date('2026-12-03T14:59:59.001Z')), 0);
  assert.equal(ttl('/weather', new Date('2026-12-03T15:00:00.000Z')), 60);
  assert.equal(ttl('/weather?date=20261204'), 0);
});

test('active versions and update messages have a short publication lag; admin and unknown types bypass', () => {
  for (const prefix of ['/version', '/versions']) {
    for (const type of [
      'android',
      'ios',
      'android_owner',
      'timetable',
      'express_bus_timetable',
      'shuttle_bus_timetable',
      'city_bus_timetable',
    ]) {
      assert.equal(ttl(`${prefix}/${type}`), 30);
    }
    for (const path of [
      `${prefix}/ios_owner`,
      `${prefix}/ios/history`,
      `${prefix}/ios?previous=true`,
      `/admin${prefix}/ios`,
    ]) {
      assert.equal(ttl(path), 0, path);
    }
  }
});

test('public contact listings exclude search terms, duplicates and non-enum category paths', () => {
  for (const ending of ['', '/ACADEMIC', '/STUDENT_SUPPORT', '/EMPLOYMENT', '/INTERNATIONAL', '/FACILITY', '/OTHER']) {
    const path = `/department-contacts${ending}`;
    assert.ok(ttl(path) > 0);
    assert.ok(ttl(`${path}?keyword=`) > 0);
    assert.equal(ttl(`${path}?keyword=student`), 0);
    assert.equal(ttl(`${path}?keyword=&keyword=`), 0);
    assert.equal(ttl(`${path}?user_id=1`), 0);
  }
  assert.equal(ttl('/department-contacts/academic'), 0);
  assert.equal(ttl('/department-contacts/ACADEMIC/1'), 0);
});

test('department lookups admit enum codes and four-digit cohorts, never student numbers or ambiguous queries', () => {
  for (const path of [
    '/dept?dept_num=35',
    '/dept?dept_num=36',
    '/dept?dept_num=74',
    '/dept?dept_num=N%2FA',
    '/depts/major',
    '/depts/major?student_year=2026',
  ]) {
    assert.ok(ttl(path) > 0, path);
  }
  for (const path of [
    '/depts',
    '/dept',
    '/dept?dept_num=99',
    '/dept?dept_num=35&dept_num=36',
    '/depts/major?student_year=',
    '/depts/major?student_year=2026135012',
    '/depts/major?student_year=2026&student_year=2025',
    '/depts/major?student_year=2026&id=1',
  ]) {
    assert.equal(ttl(path), 0, path);
  }
});
