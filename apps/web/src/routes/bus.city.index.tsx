import { useState } from 'react';
import { cn } from '@bcsdlab/utils';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import dayjs from 'dayjs';

import type { DirectionType } from 'api/bus/entity';
import { busQueries } from 'api/bus/queries';
import BusCoursePage from 'components/Bus/BusCoursePage';
import CityArrivalHistory from 'components/Bus/BusCoursePage/components/CityArrivalHistory';
import Template from 'components/Bus/BusCoursePage/components/ExternalTemplate';
import InfoFooter from 'components/Bus/BusCoursePage/components/InfoFooter';
import useBusPrefetch from 'components/Bus/BusCoursePage/hooks/useBusPrefetch';
import Layout from 'components/layout';
import { CITY_COURSES, CITY_COURSES_MAP } from 'static/bus';
import useLogger from 'utils/hooks/analytics/useLogger';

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

const getHours = (time: string) => parseInt(time.split(':')[0], 10);

function CityBusTimetable() {
  const [selectedBusNumber, setSelectedBusNumber] = useState(CITY_COURSES[3].bus_number); // 400
  const [selectedDirectionType, setSelectedDirectionType] = useState<DirectionType>(CITY_COURSES[3].direction_type); // to (병천 방면)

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
    setSelectedBusNumber(busNum);
    logger.actionEventClick({
      event_name: 'DA1',
      event_label: 'bus__bus_timetable__filter__city_route__select',
      value: `${busNum}번`,
      event_category: 'select',
    });
  };

  const handleDirectionButton = (direction: CityDirectionOption) => {
    setSelectedDirectionType(direction.value);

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

  const today = dayjs().day();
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
          <div className={styles['city-label']}>
            <div className={`${styles['city-label__button']} ${styles['city-label__title']}`}>노선</div>
            {CITY_COURSES.slice(0, 3).map((cityCourse) => (
              <button
                key={cityCourse.bus_number}
                className={cn({
                  [styles['city-label__button']]: true,
                  [styles['city-label__button--selected']]: cityCourse.bus_number === selectedBusNumber,
                })}
                type="button"
                onClick={() => handleBusNumberButton(cityCourse.bus_number)}
                onMouseEnter={() =>
                  prefetchBusTimetable({
                    type: 'city',
                    bus_number: cityCourse.bus_number,
                    direction: getDirection(cityCourse.bus_number, selectedDirectionType),
                  })
                }
              >
                {cityCourse.bus_number}번
              </button>
            ))}
          </div>

          <div className={styles['city-label']}>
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

        <CityArrivalHistory busNumber={selectedBusNumber} directionType={selectedDirectionType} />

        <Template typeNumber={2} arrivalList={processedTimetable} />

        <InfoFooter type="CITY" updated={dayjs(timetable.info.updated_at).format('YYYY-MM-DD')} />
      </div>
    </BusCoursePage>
  );
}

export const Route = createFileRoute('/bus/city/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  component: RouteComponent,
});

function RouteComponent() {
  const page = <CityBusTimetable />;

  return <Layout mobileHeader="page">{page}</Layout>;
}
