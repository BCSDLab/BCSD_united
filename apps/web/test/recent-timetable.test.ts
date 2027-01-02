import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CityCourse } from '../src/api/bus/entity';
import {
  LAST_CITY_ROUTE,
  LAST_SHUTTLE_ROUTE,
  LAST_TIMETABLE_TAB,
  lastCityRoute,
  lastShuttleDestination,
  lastTimetablePath,
} from '../src/components/Bus/BusCoursePage/recentTimetable';
import { HttpError } from '../src/interfaces/APIError';
import { isomorphicLocalStorage } from '../src/utils/ts/env';

const courses: CityCourse[] = [
  { bus_number: 400, direction_type: 'from', direction: '종합터미널' },
  { bus_number: 405, direction_type: 'to', direction: '유관순열사사적지' },
];

test('시간표 재진입 시 이전 탭과 시내버스 번호·방향·정류장을 함께 복원한다', (t) => {
  const selection = { busNumber: 405, directionType: 'to', station: 'station' };
  const values: Record<string, string> = { [LAST_TIMETABLE_TAB]: 'city', [LAST_CITY_ROUTE]: JSON.stringify(selection) };
  t.mock.method(isomorphicLocalStorage, 'getItem', (key: string) => values[key] ?? null);
  assert.equal(lastTimetablePath(), '/bus/city');
  assert.deepEqual(lastCityRoute(courses), selection);
  values[LAST_TIMETABLE_TAB] = 'express';
  assert.equal(lastTimetablePath(), '/bus/express');
  values[LAST_CITY_ROUTE] = JSON.stringify({ ...selection, station: null });
  assert.deepEqual(lastCityRoute(courses), { ...selection, station: null });
});

test('셔틀은 현재 학기의 같은 분류에 포함된 노선만 다시 열고 사라진 노선은 목록에 남는다', async (t) => {
  const route = { id: 'terminal', route_name: '터미널/천안역', type: '주중', sub_name: '' };
  const load = async () => ({
    semester_info: { name: '계절학기', from: '2026-12-21', to: '2027-01-12' },
    route_regions: [{ region: '천안', routes: [route] }],
  });
  const saved = { category: '주중노선', routeId: route.id, direction: '하교' };
  t.mock.method(isomorphicLocalStorage, 'getItem', (key: string) =>
    key === LAST_SHUTTLE_ROUTE ? JSON.stringify(saved) : null,
  );
  assert.deepEqual(await lastShuttleDestination(load), {
    to: '/bus/shuttle/terminal',
    search: { category: '주중노선' },
  });
  const offline = await lastShuttleDestination(async () => {
    throw new HttpError('offline', { code: 'NETWORK_ERROR' });
  });
  assert.deepEqual(offline, { to: '/bus/shuttle', search: { category: '주중노선' } });
  saved.category = '주말노선';
  assert.deepEqual(await lastShuttleDestination(load), { to: '/bus/shuttle', search: { category: '주말노선' } });
  saved.routeId = 'old';
  saved.category = '전체';
  assert.deepEqual(await lastShuttleDestination(load), { to: '/bus/shuttle', search: {} });
  saved.routeId = 'https://example.org';
  saved.category = 'unknown';
  assert.deepEqual(await lastShuttleDestination(load), { to: '/bus/shuttle', search: {} });
});

test('선택한 셔틀 노선이 없으면 시간표 바로가기는 별도 목록 확인 없이 저장한 분류를 연다', async (t) => {
  t.mock.method(isomorphicLocalStorage, 'getItem', () => JSON.stringify({ category: '순환노선' }));
  assert.deepEqual(await lastShuttleDestination(async () => assert.fail('unexpected fetch')), {
    to: '/bus/shuttle',
    search: { category: '순환노선' },
  });
});

test('저장된 탭을 외부 URL로 사용하지 않고 손상되거나 폐지된 노선을 복원하지 않는다', (t) => {
  let raw: string | null = null;
  t.mock.method(isomorphicLocalStorage, 'getItem', () => raw);
  assert.equal(lastTimetablePath(), '/bus/shuttle');
  assert.equal(lastCityRoute(courses), null);
  raw = 'https://example.org';
  assert.equal(lastTimetablePath(), '/bus/shuttle');
  assert.equal(lastCityRoute(courses), null);
  for (const entry of [
    { busNumber: 999, directionType: 'to', station: 'station' },
    { busNumber: 405, directionType: 'from', station: 'terminal' },
    { busNumber: 405, directionType: 'to', station: 'unknown' },
  ]) {
    raw = JSON.stringify(entry);
    assert.equal(lastCityRoute(courses), null);
  }
});
