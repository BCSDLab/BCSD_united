import { createFileRoute, redirect } from '@tanstack/react-router';

import { lastTimetablePath } from 'components/Bus/BusCoursePage/recentTimetable';

// 일반 시간표 진입만 마지막 탭으로 보낸다. 개별 노선 URL과 탭 선택은 그대로 존중한다.
export const Route = createFileRoute('/bus/')({
  ssr: false,
  beforeLoad: () => {
    throw redirect({ to: lastTimetablePath() });
  },
});
