import type { BusType, CityBusStation, CityCourse, DirectionType, ShuttleCourseResponse } from 'api/bus/entity';
import { isHttpError, isKoinError } from 'interfaces/APIError';
import ROUTES from 'static/routes';
import { isomorphicLocalStorage } from 'utils/ts/env';

export const BUS_TAB_ROUTES: Record<BusType, string> = {
  shuttle: ROUTES.BusCourseShuttle(),
  express: ROUTES.BusCourseExpress(),
  city: ROUTES.BusCourseCity(),
};

export const LAST_TIMETABLE_TAB = 'lastBusTimetableTab';
export const LAST_CITY_ROUTE = 'lastCityBusRoute';
export const LAST_EXPRESS_DIRECTION = 'lastExpressBusDirection';
export const LAST_SHUTTLE_ROUTE = 'lastShuttleBusRoute';
export const SHUTTLE_CATEGORIES = ['전체', '주중노선', '주말노선', '순환노선'];
export const RECENT_ROUTE_LABEL = '마지막으로 봤던 노선입니다';

export interface CitySelection {
  busNumber: number;
  directionType: DirectionType;
  /** 직접 선택하지 않은 정류장은 운행 방향의 기본 승차장을 따른다. */
  station: CityBusStation | null;
}

interface ShuttleSelection {
  category: string;
  routeId?: string;
  direction?: string;
}

export function lastShuttleSelection(): ShuttleSelection {
  const saved = isomorphicLocalStorage.getJSONItem<ShuttleSelection | null>(LAST_SHUTTLE_ROUTE, null);

  return {
    category: saved && SHUTTLE_CATEGORIES.includes(saved.category) ? saved.category : '전체',
    routeId: typeof saved?.routeId === 'string' ? saved.routeId : undefined,
    direction: typeof saved?.direction === 'string' ? saved.direction : undefined,
  };
}

/** 학기 변경으로 사라진 노선이나 다른 분류의 노선은 열지 않는다. */
export async function lastShuttleDestination(load: () => Promise<ShuttleCourseResponse>) {
  const { routeId, category } = lastShuttleSelection();
  const search = category === '전체' ? {} : { category };
  const list = { to: BUS_TAB_ROUTES.shuttle, search };
  if (routeId) {
    let courses;
    try {
      courses = await load();
    } catch (error) {
      // 복원 확인용 조회 실패는 목록의 정상 로딩·재시도 경로에 맡긴다.
      if (isHttpError(error) || isKoinError(error)) return list;
      throw error;
    }
    for (const { routes } of courses.route_regions) {
      const route = routes.find((item) => item.id === routeId);
      if (route && (category === '전체' || category === `${route.type}노선`)) {
        return { to: ROUTES.BusShuttleDetail({ routeId: route.id }), search };
      }
    }
  }

  return list;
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
