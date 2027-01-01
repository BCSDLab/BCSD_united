import type { BusType, CityBusStation, CityCourse, DirectionType } from 'api/bus/entity';
import ROUTES from 'static/routes';
import { isomorphicLocalStorage } from 'utils/ts/env';

export const BUS_TAB_ROUTES: Record<BusType, string> = {
  shuttle: ROUTES.BusCourseShuttle(),
  express: ROUTES.BusCourseExpress(),
  city: ROUTES.BusCourseCity(),
};

export const LAST_TIMETABLE_TAB = 'lastBusTimetableTab';
export const LAST_CITY_ROUTE = 'lastCityBusRoute';

export interface CitySelection {
  busNumber: number;
  directionType: DirectionType;
  /** 직접 선택하지 않은 정류장은 운행 방향의 기본 승차장을 따른다. */
  station: CityBusStation | null;
}

export function lastTimetablePath() {
  const tab = isomorphicLocalStorage.getItem(LAST_TIMETABLE_TAB);

  return tab === 'city' || tab === 'express' ? BUS_TAB_ROUTES[tab] : BUS_TAB_ROUTES.shuttle;
}

export function lastCityRoute(courses: CityCourse[]): CitySelection | null {
  const saved = isomorphicLocalStorage.getJSONItem<Partial<CitySelection> | null>(LAST_CITY_ROUTE, null);
  if (!saved) return null;
  const { busNumber, directionType, station } = saved;
  const course = courses.find((item) => item.bus_number === busNumber && item.direction_type === directionType);
  if (!course || (station !== null && station !== 'koreatech' && station !== 'station' && station !== 'terminal'))
    return null;

  return { busNumber: course.bus_number, directionType: course.direction_type, station };
}
