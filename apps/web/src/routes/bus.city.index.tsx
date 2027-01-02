import { useEffect, useState } from 'react';
import { cn } from '@bcsdlab/utils';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';
import dayjs from 'dayjs';

import type { DirectionType } from 'api/bus/entity';
import { busQueries } from 'api/bus/queries';
import BusCoursePage from 'components/Bus/BusCoursePage';
import CityArrivalHistory from 'components/Bus/BusCoursePage/components/CityArrivalHistory';
import Template from 'components/Bus/BusCoursePage/components/ExternalTemplate';
import InfoFooter from 'components/Bus/BusCoursePage/components/InfoFooter';
import useBusPrefetch from 'components/Bus/BusCoursePage/hooks/useBusPrefetch';
import {
  type CitySelection,
  LAST_CITY_ROUTE,
  lastCityRoute,
  RECENT_ROUTE_LABEL,
} from 'components/Bus/BusCoursePage/recentTimetable';
import { SSRLayout } from 'components/layout';
import Tooltip from 'components/ui/Tooltip';
import { CITY_COURSES, CITY_COURSES_MAP, DEFAULT_CITY_BUS_NUMBER } from 'static/bus';
import useLogger from 'utils/hooks/analytics/useLogger';
import useMount from 'utils/hooks/state/useMount';
import { loadPageData, validatePageInput } from 'utils/ssr/pageData';
import { createPageLoader, definePageLoad } from 'utils/ssr/pageLoader';
import { useServerNow } from 'utils/ssr/useServerNow';
import { kstDayOfWeek } from 'utils/ts/calendar';
import { isomorphicLocalStorage } from 'utils/ts/env';

import styles from 'pages/bus/city/CityBusTimetable.module.scss';

interface CityDirectionOption {
  label: string;
  value: DirectionType;
}

type DayType = '평일' | '주말';
type TimetableRow = [am: string, pm: string];

const cityBusDirections: CityDirectionOption[] = [
  { label: '천안방면', value: 'from' },
  { label: '병천방면', value: 'to' },
];

const routeOptions = CITY_COURSES.filter((course) => course.direction_type === 'from');
const tooltipArrows = ['bottom-left', 'bottom', 'bottom-right'] as const;

const getHours = (time: string) => parseInt(time.split(':')[0], 10);
const DEFAULT_CITY_SELECTION: CitySelection = {
  busNumber: DEFAULT_CITY_BUS_NUMBER,
  directionType: 'from',
  station: null,
};

function CityBusTimetable() {
  // 서버와 첫 클라이언트 렌더는 기본 노선으로 일치시키고 저장된 노선은 하이드레이션 이후 복원한다.
  const mounted = useMount();
  const [saved] = useState(() => lastCityRoute(CITY_COURSES));
  const [selection, setSelection] = useState(saved ?? DEFAULT_CITY_SELECTION);
  const previous = mounted ? saved : null;
  const {
    busNumber: selectedBusNumber,
    directionType: selectedDirectionType,
    station,
  } = mounted ? selection : DEFAULT_CITY_SELECTION;

  useEffect(() => {
    if (mounted) isomorphicLocalStorage.setJSONItem(LAST_CITY_ROUTE, selection);
  }, [mounted, selection]);

  const prefetchBusTimetable = useBusPrefetch();
  const logger = useLogger();

  const selectedDirection = CITY_COURSES_MAP.get(`${selectedBusNumber}-${selectedDirectionType}`)?.direction ?? '';

  const { data: timetable } = useSuspenseQuery({
    ...busQueries.cityTimetable({
      bus_number: selectedBusNumber,
      direction: selectedDirection,
    }),
    select: (response) => ({
      info: response,
      type: 'city' as const,
    }),
  });

  const handleBusNumberButton = (busNum: number) => {
    setSelection({ ...selection, busNumber: busNum });
    logger.actionEventClick({
      event_name: 'DA1',
      event_label: 'bus__bus_timetable__filter__city_route__select',
      value: `${busNum}번`,
      event_category: 'select',
    });
  };

  const handleDirectionButton = (direction: CityDirectionOption) => {
    setSelection({ ...selection, directionType: direction.value });

    logger.actionEventClick({
      event_name: 'DA1',
      event_label: 'bus__bus_timetable__filter__city_direction__select',
      value: direction.label,
      event_category: 'select',
    });
  };

  function getDirection(bus_number: number, direction_type: DirectionType) {
    return CITY_COURSES_MAP.get(`${bus_number}-${direction_type}`)?.direction ?? '';
  }

  const today = kstDayOfWeek(useServerNow());
  const dayType: DayType = today === 0 || today === 6 ? '주말' : '평일';
  const busTimetables = timetable.info.bus_timetables ?? [];
  const todayTimetable = busTimetables.find((item) => item.day_of_week === dayType);
  const departInfo = todayTimetable?.depart_info ?? [];

  const amTimes = departInfo.filter((time) => getHours(time) < 12);
  const pmTimes = departInfo.filter((time) => getHours(time) >= 12);
  const maxLength = Math.max(amTimes.length, pmTimes.length);

  const processedTimetable: TimetableRow[] = Array.from({ length: maxLength }, (_, index) => [
    amTimes[index] || '',
    pmTimes[index] || '',
  ]);

  return (
    <BusCoursePage boardingLocation={selectedDirectionType === 'from' ? '코리아텍' : '천안 터미널'}>
      <div className={styles['timetable-container']}>
        <div className={styles['city-container']}>
          <div
            role="group"
            aria-label="노선"
            className={cn({ [styles['city-label']]: true, [styles['city-label--recent']]: !!previous })}
          >
            <div className={`${styles['city-label__button']} ${styles['city-label__title']}`}>노선</div>
            {routeOptions.map(({ bus_number: number }, index) => (
              <Tooltip
                key={number}
                open={previous?.busNumber === number}
                arrow={tooltipArrows[index]}
                content={RECENT_ROUTE_LABEL}
              >
                <button
                  className={cn({
                    [styles['city-label__button']]: true,
                    [styles['city-label__button--selected']]: number === selectedBusNumber,
                  })}
                  type="button"
                  aria-pressed={number === selectedBusNumber}
                  onClick={() => handleBusNumberButton(number)}
                  onMouseEnter={() =>
                    prefetchBusTimetable({
                      type: 'city',
                      bus_number: number,
                      direction: getDirection(number, selectedDirectionType),
                    })
                  }
                >
                  {number}번
                </button>
              </Tooltip>
            ))}
          </div>

          <div className={styles['city-label']} role="group" aria-label="운행 방향">
            <div className={`${styles['city-label__button']} ${styles['city-label__title']}`}>운행</div>
            {cityBusDirections.map((cityBusDirection) => (
              <button
                key={cityBusDirection.value}
                className={cn({
                  [styles['city-label__button']]: true,
                  [styles['city-label__button--selected']]: cityBusDirection.value === selectedDirectionType,
                  [styles['city-label__button--byeongcheon']]: cityBusDirection.value === 'to',
                })}
                type="button"
                aria-pressed={cityBusDirection.value === selectedDirectionType}
                onClick={() => handleDirectionButton(cityBusDirection)}
                onMouseEnter={() =>
                  prefetchBusTimetable({
                    type: 'city',
                    bus_number: selectedBusNumber,
                    direction: getDirection(selectedBusNumber, cityBusDirection.value),
                  })
                }
              >
                {cityBusDirection.label}
              </button>
            ))}
          </div>
        </div>

        <CityArrivalHistory
          busNumber={selectedBusNumber}
          directionType={selectedDirectionType}
          station={station}
          onStationChange={(next) => setSelection({ ...selection, station: next })}
        />

        <Template typeNumber={2} arrivalList={processedTimetable} />

        <InfoFooter type="CITY" updated={dayjs(timetable.info.updated_at).format('YYYY-MM-DD')} />
      </div>
    </BusCoursePage>
  );
}

const loadPage = definePageLoad(async ({ queryClient }, cacheControl) => {
  const direction = CITY_COURSES_MAP.get(`${DEFAULT_CITY_BUS_NUMBER}-from`)?.direction ?? '';
  await Promise.all([
    queryClient.fetchQuery(busQueries.cityTimetable({ bus_number: DEFAULT_CITY_BUS_NUMBER, direction })),
    queryClient.fetchQuery(busQueries.notice()),
  ]);

  cacheControl.enablePublicCache('public, s-maxage=60, stale-while-revalidate=300');

  return {};
});

const getPageData = createServerFn({ method: 'GET', strict: { output: false } })
  .validator(validatePageInput)
  .handler(({ data }) => loadPageData(data, loadPage));
const pageLoader = createPageLoader(getPageData, loadPage);

export const Route = createFileRoute('/bus/city/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ params, deps, context }) => pageLoader({ params, search: deps.search }, context),
  component: RouteComponent,
});

function RouteComponent() {
  return (
    <SSRLayout mobileHeader="page">
      <CityBusTimetable />
    </SSRLayout>
  );
}
