import { createFileRoute, redirect } from '@tanstack/react-router';

import { busQueries } from 'api/bus/queries';
import {
  BUS_TAB_ROUTES,
  lastShuttleDestination,
  lastTimetablePath,
} from 'components/Bus/BusCoursePage/recentTimetable';
import { withStaticFetchRetry } from 'utils/ts/edgeCache';
import { queryClient } from 'utils/ts/queryClient';

// 시간표 바로가기와 셔틀 탭에서만 복원한다. 목록·상세 링크와 뒤로가기는 가로채지 않는다.
export const Route = createFileRoute('/bus/')({
  ssr: false,
  beforeLoad: async ({ search }) => {
    const to = search.tab === 'shuttle' ? BUS_TAB_ROUTES.shuttle : lastTimetablePath();
    if (to !== BUS_TAB_ROUTES.shuttle) throw redirect({ to });

    const destination = await lastShuttleDestination(() =>
      withStaticFetchRetry('bus.shuttle-course', () => queryClient.fetchQuery(busQueries.shuttleCourse())),
    );
    throw redirect(destination);
  },
});
