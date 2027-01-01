import { useEffect, useState } from 'react';
import { cn } from '@bcsdlab/utils';
import { useQuery } from '@tanstack/react-query';
import { ClientOnly, createFileRoute } from '@tanstack/react-router';
import dayjs from 'dayjs';

import { busQueries } from 'api/bus/queries';
import BusCoursePage from 'components/Bus/BusCoursePage';
import Template from 'components/Bus/BusCoursePage/components/ExternalTemplate';
import InfoFooter from 'components/Bus/BusCoursePage/components/InfoFooter';
import useBusPrefetch from 'components/Bus/BusCoursePage/hooks/useBusPrefetch';
import { LAST_EXPRESS_DIRECTION, RECENT_ROUTE_LABEL } from 'components/Bus/BusCoursePage/recentTimetable';
import Layout from 'components/layout';
import Tooltip from 'components/ui/Tooltip';
import { EXPRESS_COURSES } from 'static/bus';
import useLogger from 'utils/hooks/analytics/useLogger';
import { isomorphicLocalStorage } from 'utils/ts/env';

import styles from 'pages/bus/express/ExpressBusTimetable.module.scss';

const SKELETON_ROWS = Array.from({ length: 10 }, () => ['', '']);

interface ExpressBusTimetable {
  departure: string;
  arrival: string;
  charge: number;
}

function ExpressBusTimetable() {
  const [previous] = useState(() => {
    const direction = isomorphicLocalStorage.getItem(LAST_EXPRESS_DIRECTION);

    return EXPRESS_COURSES.find((course) => course.direction === direction);
  });
  const [selectedCourse, setSelectedCourse] = useState<(typeof EXPRESS_COURSES)[number]>(
    previous ?? EXPRESS_COURSES[0],
  );
  const { data: timetable, isLoading } = useQuery(busQueries.expressTimetable(selectedCourse));

  useEffect(() => {
    isomorphicLocalStorage.setItem(LAST_EXPRESS_DIRECTION, selectedCourse.direction);
  }, [selectedCourse]);

  const prefetchBusTimetable = useBusPrefetch();
  const logger = useLogger();

  function buildArrivalList(busTimetables: ExpressBusTimetable[]) {
    const getHours = (time: string) => parseInt(time.split(':')[0], 10);

    const morning = busTimetables.map((t) => t.departure).filter((time) => getHours(time) < 12);
    const afternoon = busTimetables.map((t) => t.departure).filter((time) => getHours(time) >= 12);
    const maxLength = Math.max(morning.length, afternoon.length);

    return Array.from({ length: maxLength }, (_, idx) => [morning[idx] || '', afternoon[idx] || '']);
  }

  const arrivalList =
    isLoading || !timetable ? SKELETON_ROWS : buildArrivalList(timetable.bus_timetables as ExpressBusTimetable[]);

  return (
    <BusCoursePage boardingLocation={selectedCourse.direction === 'from' ? '코리아텍' : '천안 터미널'}>
      <div className={styles['timetable-container']}>
        <div
          className={cn({ [styles['course-category']]: true, [styles['course-category--recent']]: !!previous })}
          role="group"
          aria-label="운행 방향"
        >
          <div className={`${styles['course-category__button']} ${styles['course-category__label']}`}>운행</div>
          {EXPRESS_COURSES.map((course, index) => (
            <Tooltip
              key={course.direction}
              open={course === previous}
              arrow={index === 0 ? 'bottom-left' : 'bottom-right'}
              content={RECENT_ROUTE_LABEL}
            >
              <button
                className={cn({
                  [styles['course-category__button']]: true,
                  [styles['course-category__button--selected']]: course === selectedCourse,
                })}
                type="button"
                aria-pressed={course === selectedCourse}
                onClick={() => {
                  setSelectedCourse(course);
                  logger.actionEventClick({
                    event_name: 'DA1',
                    event_label: 'bus__bus_timetable__filter__daeseong_direction__select',
                    value: course.name,
                    event_category: 'select',
                  });
                }}
                onMouseEnter={() =>
                  prefetchBusTimetable({
                    type: 'express',
                    bus_type: course.bus_type,
                    direction: course.direction,
                    region: course.region,
                  })
                }
              >
                {course.name}
              </button>
            </Tooltip>
          ))}
        </div>

        <Template typeNumber={1} arrivalList={arrivalList} />

        <InfoFooter type="EXPRESS" updated={dayjs(timetable?.updated_at).format('YYYY-MM-DD')} />
      </div>
    </BusCoursePage>
  );
}

export const Route = createFileRoute('/bus/express/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  component: RouteComponent,
});

function RouteComponent() {
  return (
    <Layout mobileHeader="page">
      <ClientOnly>
        <ExpressBusTimetable />
      </ClientOnly>
    </Layout>
  );
}
