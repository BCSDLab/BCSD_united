import { useEffect } from 'react';
import { cn } from '@bcsdlab/utils';
import { useRouter, useLocation } from '@tanstack/react-router';

import { BUS_TAB_ROUTES, LAST_TIMETABLE_TAB } from 'components/Bus/BusCoursePage/recentTimetable';
import BusNotice from 'components/Bus/BusNotice';
import { BUS_TYPES } from 'static/bus';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import { isomorphicLocalStorage } from 'utils/ts/env';

import styles from './BusTabs.module.scss';

export default function BusTabs() {
  const router = useRouter();
  const routeLocation = useLocation();
  const logger = useLogger();

  const pathParts = routeLocation.pathname.split('/');
  const selectedTab = pathParts[2] ?? 'shuttle';

  useEffect(() => {
    isomorphicLocalStorage.setItem(LAST_TIMETABLE_TAB, selectedTab);
  }, [selectedTab]);

  const onClickBusTab = (type: (typeof BUS_TYPES)[number]) => {
    logger.actionEventClick({
      event_name: 'DA1',
      event_label: 'bus__bus_timetable__filter__bus_type__click',
      value: type.tabValue,
    });
    if (type.key === 'shuttle' && selectedTab !== 'shuttle') {
      router.navigate({ to: ROUTES.BusTimetable(), search: { tab: 'shuttle' }, replace: true });
    } else {
      router.navigate({ href: BUS_TAB_ROUTES[type.key], replace: true });
    }
  };

  return (
    <section className={styles.template}>
      <BusNotice loggingLocation={selectedTab} variant="timetable" />
      <ul className={styles.tabs} role="tablist">
        {BUS_TYPES.map((type) => (
          <li key={type.key} role="tab" aria-selected={selectedTab === type.key}>
            <button
              type="button"
              onClick={() => onClickBusTab(type)}
              onMouseEnter={() => {
                if (selectedTab !== type.key) {
                  router.preloadRoute({ to: BUS_TAB_ROUTES[type.key] });
                }
              }}
              className={cn({
                [styles.tabs__tab]: true,
                [styles['tabs__tab--selected']]: selectedTab === type.key,
              })}
            >
              {type.tabName}
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}
