import { lazy, useEffect, useState } from 'react';
import type { QueryClient } from '@tanstack/react-query';
import { createFileRoute, useSearch, useParams } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import { deptQueries } from 'api/dept/queries';
import type { Semester, TimetableFrameListResponse } from 'api/timetable/entity';
import {
  createDefaultTimetableFrameList,
  isValidTimetableFrameId,
  timetableQueries,
  timetableQueryKeys,
} from 'api/timetable/queries';
import { SSRLayout } from 'components/layout';
import MobilePageHeader from 'components/layout/MobilePageHeader';
import { TimetableEditButton } from 'components/TimetablePage/components/MobileHeaderActions';
import useTimetableFrameList from 'components/TimetablePage/hooks/useTimetableFrameList';
import DefaultPage from 'components/TimetablePage/MainTimetablePage/DefaultPage';
import { isKoinError } from 'interfaces/APIError';
import { TIMETABLE_SEMESTER_COOKIE_KEY } from 'static/url';
import useLogger from 'utils/hooks/analytics/useLogger';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useGoBack from 'utils/hooks/routing/useGoBack';
import useScrollToTop from 'utils/hooks/ui/useScrollToTop';
import { loadPageData, validatePageInput } from 'utils/ssr/pageData';
import { createPageLoader, definePageLoad, type PageLoadContext } from 'utils/ssr/pageLoader';
import type { ServerRequestContext } from 'utils/ssr/requestContext';
import { getSemesterFromQuery, resolveInitialTimetableSemester } from 'utils/timetable/semester';
import { parseSemesterCookie } from 'utils/timetable/semesterCookie';
import { isomorphicSessionStorage } from 'utils/ts/env';
import getElapsedSeconds from 'utils/ts/getElapsedSeconds';
import { isUnauthorizedError } from 'utils/ts/httpError';
import { SemesterProvider, useSemester } from 'utils/zustand/semester';

import styles from 'pages/timetable/TimetablePage.module.scss';

const MobilePage = lazy(() =>
  import('components/TimetablePage/MainTimetablePage/MobilePage').then((mod) => ({ default: mod.MobilePage })),
);

const prefetchBaseTimetableData = async (queryClient: QueryClient) => {
  await Promise.all([
    queryClient.prefetchQuery(timetableQueries.semesterInfo()),
    queryClient.prefetchQuery(deptQueries.list()),
  ]);
};

const setDefaultTimetableFrameList = (queryClient: QueryClient, isLoggedIn: boolean, semester: Semester) => {
  queryClient.setQueryData(timetableQueryKeys.frameList(semester, isLoggedIn), createDefaultTimetableFrameList());
};

async function prefetchTimetableData(
  queryClient: QueryClient,
  isLoggedIn: boolean,
  userType: ServerRequestContext['userType'],
  query: PageLoadContext['search'],
  validatedFrameId: number | null,
  savedSemester: Semester | null,
  now: Date,
): Promise<Semester> {
  // 학기·학과 목록은 사용자 학기와 무관하므로 먼저 띄워 두고 각 분기에서 기다린다. prefetchQuery는 실패해도 reject하지 않는다
  const baseTimetablePrefetch = prefetchBaseTimetableData(queryClient);

  try {
    const mySemesterData = await queryClient.fetchQuery(timetableQueries.mySemester(isLoggedIn, { userType }));
    const userSemester = mySemesterData?.semesters?.[0];
    const semester = resolveInitialTimetableSemester(query.year, query.term, savedSemester, userSemester, now);

    if (!userSemester && !savedSemester && !getSemesterFromQuery(query.year, query.term)) {
      setDefaultTimetableFrameList(queryClient, isLoggedIn, semester);
      await baseTimetablePrefetch;

      return semester;
    }

    let timetableFrameList: TimetableFrameListResponse;

    try {
      timetableFrameList = await queryClient.fetchQuery(timetableQueries.frameList(isLoggedIn, semester, { userType }));
    } catch (error) {
      if (!(isKoinError(error) && error.status === 404)) {
        throw error;
      }

      setDefaultTimetableFrameList(queryClient, isLoggedIn, semester);
      await baseTimetablePrefetch;

      return semester;
    }

    const mainFrame = timetableFrameList.find((frame) => frame.is_main);
    const hasValidatedFrame =
      validatedFrameId !== null && timetableFrameList.some((frame) => frame.id === validatedFrameId);
    const currentFrameId = hasValidatedFrame ? validatedFrameId : (mainFrame?.id ?? null);

    const prefetchPromises = [baseTimetablePrefetch];

    if (currentFrameId !== null) {
      prefetchPromises.push(queryClient.prefetchQuery(timetableQueries.lectureInfo(isLoggedIn, currentFrameId)));
    }

    await Promise.all(prefetchPromises);

    return semester;
  } catch (error) {
    const isAuthError = isUnauthorizedError(error);
    const isForbiddenError = isKoinError(error) && error.status === 403;
    if (!isAuthError && !isForbiddenError) throw error;
    const semester = resolveInitialTimetableSemester(query.year, query.term, savedSemester, undefined, now);
    setDefaultTimetableFrameList(queryClient, isLoggedIn, semester);
    await baseTimetablePrefetch;

    return semester;
  }
}

function TimetablePage() {
  const isMobile = useMediaQuery();
  useScrollToTop();
  const semester = useSemester();

  const routeQuery: Record<string, string | string[] | undefined> = {
    ...useSearch({ strict: false }),
    ...useParams({ strict: false }),
  };

  const logger = useLogger();
  const goBack = useGoBack();
  const { timetableFrameId } = routeQuery;
  const { data: timetableFrameList } = useTimetableFrameList(semester);
  const mainFrame = timetableFrameList.find((frame) => frame.is_main === true);
  const mainFrameId = isValidTimetableFrameId(mainFrame?.id) ? mainFrame.id : 0;
  const queryFrameId = typeof timetableFrameId === 'string' ? Number(timetableFrameId) : Number.NaN;
  const hasQueryFrame = timetableFrameList.some((frame) => frame.id === queryFrameId);
  const initialFrameId = hasQueryFrame ? queryFrameId : mainFrameId;
  const [currentFrameIndex, setCurrentFrameIndex] = useState(initialFrameId);
  const resolvedCurrentFrameIndex = timetableFrameList.some((frame) => frame.id === currentFrameIndex)
    ? currentFrameIndex
    : initialFrameId;

  useEffect(() => {
    isomorphicSessionStorage.setItem('enterTimetablePage', new Date().getTime().toString());
  }, []);

  const handleBack = () => {
    logger.actionEventClick({
      team: 'USER',
      event_label: 'timetable_back',
      value: '뒤로가기버튼',
      previous_page: '시간표',
      current_page: '메인',
      duration_time: getElapsedSeconds('enterTimetablePage'),
    });
    goBack();
  };

  return (
    <>
      <MobilePageHeader title="시간표" rightAction={<TimetableEditButton />} onBack={handleBack} />
      <div className={styles.page}>
        {!isMobile ? (
          <DefaultPage timetableFrameId={resolvedCurrentFrameIndex} setCurrentFrameId={setCurrentFrameIndex} />
        ) : (
          <MobilePage timetableFrameId={resolvedCurrentFrameIndex} setCurrentFrameId={setCurrentFrameIndex} />
        )}
      </div>
    </>
  );
}

const loadPage = definePageLoad(async ({ search: query, queryClient, getCookie }, cacheControl, serverRequest) => {
  const frameId = Number(query.timetableFrameId);
  const validatedFrameId = isValidTimetableFrameId(frameId) ? frameId : null;
  const savedSemester = parseSemesterCookie(getCookie(TIMETABLE_SEMESTER_COOKIE_KEY));
  const now = new Date(serverRequest.now);
  const hasExplicitPreference = savedSemester !== null || getSemesterFromQuery(query.year, query.term) !== null;

  let initialSemester: Semester;
  if (serverRequest.isLoggedIn) {
    initialSemester = await prefetchTimetableData(
      queryClient,
      serverRequest.isLoggedIn,
      serverRequest.userType,
      query,
      validatedFrameId,
      savedSemester,
      now,
    );
  } else {
    initialSemester = resolveInitialTimetableSemester(query.year, query.term, savedSemester, undefined, now);
    setDefaultTimetableFrameList(queryClient, false, initialSemester);
    if (!savedSemester) cacheControl.enablePublicCache();
  }

  return { initialSemester, hasExplicitPreference };
});

const getPageData = createServerFn({ method: 'GET', strict: { output: false } })
  .validator(validatePageInput)
  .handler(({ data }) => loadPageData(data, loadPage));
const pageLoader = createPageLoader(getPageData, loadPage);

export const Route = createFileRoute('/timetable/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ params, deps, context }) => pageLoader({ params, search: deps.search }, context),
  component: RouteComponent,
});

function RouteComponent() {
  const { initialSemester, hasExplicitPreference } = Route.useLoaderData();
  const page = (
    <SemesterProvider
      key={`${initialSemester.year}-${initialSemester.term}-${hasExplicitPreference}`}
      initialSemester={initialSemester}
      hasExplicitPreference={hasExplicitPreference}
    >
      <TimetablePage />
    </SemesterProvider>
  );

  return <SSRLayout mobileHeader="page">{page}</SSRLayout>;
}
