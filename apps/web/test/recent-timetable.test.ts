import assert from 'node:assert/strict';
import { test } from 'node:test';

import type { CityCourse } from '../src/api/bus/entity';
import {
  LAST_CITY_ROUTE,
  LAST_TIMETABLE_TAB,
  lastCityRoute,
  lastTimetablePath,
} from '../src/components/Bus/BusCoursePage/recentTimetable';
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
