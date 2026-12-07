import assert from 'node:assert/strict';
import { test } from 'node:test';
import { schedulesTtl } from '@api/koin-db/public-schedules';

const noon = new Date('2026-02-28T12:00:00+09:00');
const ttl = (path: string, now = noon) => schedulesTtl(new URL(path, 'https://api.koreatech.in'), now);

function journeys(date: string, time = '08:00') {
  const params = `date=${date}&time=${time}&depart=KOREATECH&arrival=TERMINAL`;
  return { route: `/bus/route?bus_type=ALL&${params}`, search: `/bus/search?${params}` };
}

test('public catalogs accept the Java semester formats, not personalized schedules or unrestricted searches', () => {
  for (const path of [
    '/semesters',
    '/v3/semesters',
    '/lectures?semester_date=20261',
    '/lectures?semester_date=2025-겨울',
    '/v3/lectures?year=2026&term=1학기',
    '/course/registration/search?semester=여름학기&year=2026',
  ])
    assert.equal(ttl(path), 300, path);
  for (const path of [
    '/semesters/check',
    '/v3/semesters/check',
    '/timetables?semester=20261',
    '/v3/timetables/main/lectures',
    '/course/registration/precourse?timetable_frame_id=1',
    '/course/registration/search',
    '/course/registration/search?year=2026',
    '/course/registration/search?year=2026&semester=FIRST',
    '/course/registration/search?year=2026&semester=1학기&name=private',
    '/lectures?semester_date=20263',
    '/v3/lectures?year=2026&term=WINTER',
    '/v3/lectures?year=2026&year=2027&term=겨울학기',
    '/v3/lectures?year=2026&year=2026',
    '/semesters?userId=1',
  ])
    assert.equal(ttl(path), 0, path);
});

test('shuttle details require the listed ObjectId shape; timetable filters exclude ignored and partial region values', () => {
  const detail = '/bus/timetable/shuttle/675013f9465776d6265ddfdb';
  assert.equal(ttl(detail), 60);
  assert.equal(ttl('/bus/courses/shuttle'), 60);
  assert.equal(ttl('/bus/courses'), 300);
  for (const [type, region] of [
    ['shuttle', '청주'],
    ['commuting', '세종'],
    ['express', '천안'],
  ]) {
    assert.equal(ttl(`/bus/timetable/v2?region=${region}&direction=from&bus_type=${type}`), 60);
  }
  for (const path of [
    `${detail}/private`,
    `${detail}?timetable_frame_id=1`,
    '/bus/timetable/shuttle/1',
    '/bus/timetable/v2?bus_type=express&direction=from&region=ignored',
    '/bus/timetable/v2?bus_type=commuting&direction=from&region=천',
    '/bus/timetable/v2?bus_type=city&direction=to&region=천안',
    '/bus/notice',
    '/bus?bus_type=city&depart=koreatech&arrival=terminal',
    '/bus/city/arrival-history',
    '/bus/timetable/city?bus_number=400&direction=병천3리',
  ])
    assert.equal(ttl(path), 0, path);
});

test('fixed schedules use valid near-term KST dates, while legacy express searches only admit today', () => {
  assert.equal(ttl(journeys('2026-02-28').search), 60);
  assert.equal(ttl(journeys('2026-03-01').search), 0);
  assert.equal(ttl(journeys('2026-03-06').route), 60);
  for (const path of [
    journeys('2026-03-07').route,
    journeys('2026-02-30').route,
    journeys('2026-02-27').route,
    journeys('2026-02-28', '24:00').route,
    journeys('2026-02-28', '08:00:10').route,
    journeys('2026-02-28').route.replace('ALL', 'invalid'),
    journeys('2026-02-28').route.replace('TERMINAL', 'KOREATECH'),
    `${journeys('2026-02-28').search}&depart=STATION`,
    `${journeys('2026-02-28').route}&debug=1`,
  ])
    assert.equal(ttl(path), 0, path);
  const midnight = new Date('2026-03-01T00:00:00+09:00');
  assert.equal(ttl(journeys('2026-02-28').route, new Date(midnight.getTime() - 1500)), 1);
  assert.equal(ttl(journeys('2026-02-28').route, midnight), 0);
  assert.equal(ttl(journeys('2026-03-01').search, midnight), 60);
});

test('Redis-backed express schedules cannot outlive the 00:30 KST refresh even for legacy bus searches', () => {
  const justBeforeRefresh = new Date('2026-02-28T00:29:58.500+09:00');
  assert.equal(ttl('/bus/timetable/v2?bus_type=express&direction=to&region=천안', justBeforeRefresh), 1);
  assert.equal(ttl(journeys('2026-02-28').search, justBeforeRefresh), 1);
  assert.equal(ttl(journeys('2026-02-28').route, justBeforeRefresh), 60);
});
