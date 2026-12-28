import { useEffect, useRef } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import { cafeteriaQueries } from 'api/cafeteria/queries';
import type { Opens } from 'api/coopshop/entity';
import { coopshopQueries } from 'api/coopshop/queries';
import type { DiningPlace, DiningType } from 'api/dinings/entity';
import SoldoutReportIcon from 'assets/svg/cafeteria/soldout-report-icon.svg';
import CafeteriaInfoButton from 'components/cafeteria/components/CafeteriaInfoButton';
import { CafeteriaServerProvider } from 'components/cafeteria/context/CafeteriaServerContext';
import { useCafeteriaParams } from 'components/cafeteria/hooks/useCafeteriaParams';
import MobileCafeteriaPage from 'components/cafeteria/MobileCafeteriaPage';
import SoldoutReportModal from 'components/cafeteria/MobileCafeteriaPage/components/SoldoutReportModal';
import PCCafeteriaPage from 'components/cafeteria/PCCafeteriaPage';
import { convertDateToSimpleString } from 'components/cafeteria/utils/time';
import showMobileToast from 'components/feedback/Toast/showMobileToast';
import Layout from 'components/layout';
import MobilePageHeader from 'components/layout/MobilePageHeader';
import type { Portal } from 'components/modal/Modal/PortalProvider';
import InducingLoginModal from 'components/ui/InducingLoginModal';
import HeaderIconButton from 'components/ui/PageHeader/HeaderIconButton';
import { DINING_TYPE_MAP } from 'static/cafeteria';
import { useABTestViewWithStatus } from 'utils/hooks/abTest/useABTestView';
import useLogger from 'utils/hooks/analytics/useLogger';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useModalPortal from 'utils/hooks/layout/useModalPortal';
import useIsLoggedIn from 'utils/hooks/state/useIsLoggedIn';
import useScrollToTop from 'utils/hooks/ui/useScrollToTop';
import useUiText from 'utils/language/useUiText';
import { loadPageData, validatePageInput } from 'utils/ssr/pageData';
import { createPageLoader, definePageLoad } from 'utils/ssr/pageLoader';
import { kstDayOfWeek, kstTimeOn } from 'utils/ts/calendar';

import styles from 'pages/cafeteria/Cafeteria.module.css';

const SOLDOUT_REPORT_AB_TEST_VARIABLE = 'icon_location';
const SOLDOUT_REPORT_VARIANT_HEADER = 'soldout_design_A';

// 토요일/일요일은 항상 각자 고유 라벨('토요일'/'일요일')로 내려온다. 시험기간처럼 시간이
// 바뀌는 시기엔 라벨은 그대로고 그 안의 open_time/close_time만 바뀐다.
const COOP_DAY_LABEL: Record<number, Opens['day_of_week']> = {
  0: '일요일',
  1: '평일',
  2: '평일',
  3: '평일',
  4: '평일',
  5: '평일',
  6: '토요일',
};

const HH_MM = /^([0-1]\d|2[0-3]):([0-5]\d)$/;

function isWithinOperatingHours(opens: Opens[], viewedDate: Date, diningType: DiningType, liveNow: Date): boolean {
  const schedule = opens.find(
    (open) =>
      open.day_of_week === COOP_DAY_LABEL[kstDayOfWeek(viewedDate)] && open.type === DINING_TYPE_MAP[diningType],
  );
  // 일요일/토요일 아침처럼 시간 대신 "미운영"·"조식 미운영" 같은 안내 문구가 올 수도 있다 — 유효한 HH:mm일 때만 운영 중으로 본다.
  if (!schedule || !HH_MM.test(schedule.open_time) || !HH_MM.test(schedule.close_time)) return false;

  const [openHour, openMinute] = schedule.open_time.split(':').map(Number);
  const [closeHour, closeMinute] = schedule.close_time.split(':').map(Number);

  return (
    liveNow >= kstTimeOn(viewedDate, openHour, openMinute) && liveNow < kstTimeOn(viewedDate, closeHour, closeMinute)
  );
}

function Cafeteria() {
  const t = useUiText();
  const isMobile = useMediaQuery();
  const { date, diningType } = useCafeteriaParams();
  const { data: cafeteriaInfo } = useSuspenseQuery(coopshopQueries.cafeteriaInfo());
  const logger = useLogger();
  const portalManager = useModalPortal();
  const isLoggedIn = useIsLoggedIn();
  const { variant: soldoutReportView, isPending: isSoldoutReportPending } = useABTestViewWithStatus(
    SOLDOUT_REPORT_AB_TEST_VARIABLE,
  );
  const isSoldoutReportHeaderVariant = soldoutReportView === SOLDOUT_REPORT_VARIANT_HEADER;
  const isSoldoutReportHeaderReady = !isSoldoutReportPending && isSoldoutReportHeaderVariant;
  const isSoldoutReportCardReady = !isSoldoutReportPending && !isSoldoutReportHeaderVariant;
  const hasLoggedSoldoutExposureRef = useRef(false);

  useScrollToTop();

  useEffect(() => {
    if (soldoutReportView === 'default' || hasLoggedSoldoutExposureRef.current) return;
    hasLoggedSoldoutExposureRef.current = true;
    logger.actionEventClick({
      event_name: 'DA1',
      screen_view: 'cafeteria',
      event_category: 'exposure',
      event_label: 'cafeteria__dining__abtest__exposure',
      value: isSoldoutReportHeaderVariant ? 'A안' : 'B안',
    });
  }, [soldoutReportView, isSoldoutReportHeaderVariant, logger]);

  const openSoldoutReportModal = (initialPlace?: DiningPlace) => {
    if (!window.matchMedia('(pointer: coarse)').matches) {
      showMobileToast('info', t('dining__main__report_mobile_only__error'));

      return;
    }

    if (!isWithinOperatingHours(cafeteriaInfo.opens, date.current(), diningType, new Date())) {
      showMobileToast('info', t('dining__main__report_outside_operating_hours__error'));

      return;
    }

    if (!isLoggedIn) {
      portalManager.open((portalOption: Portal) => (
        <InducingLoginModal
          actionTitle={t('dining__main__report_feature__label')}
          title={t('dining__main__report_login_required__title')}
          detailExplanation={t('dining__main__report_login_required__description')}
          cancelLabel={t('dining__main__report_login_cancel__button')}
          loginLabel={t('dining__main__report_login_confirm__button')}
          onClose={portalOption.close}
        />
      ));

      return;
    }

    const variantLabel = isSoldoutReportHeaderVariant ? 'A안' : 'B안';
    logger.actionEventClick({
      event_name: 'DA1',
      screen_view: 'cafeteria',
      event_label: 'cafeteria__dining__soldout__start',
      value: isSoldoutReportHeaderVariant ? variantLabel : `${variantLabel}_${initialPlace ?? ''}`,
    });
    portalManager.open((portalOption: Portal) => (
      <SoldoutReportModal
        initialPlace={initialPlace}
        variantLabel={variantLabel}
        onClose={() => portalOption.close()}
      />
    ));
  };

  return (
    <>
      <MobilePageHeader
        title={t('dining__main__menu__title')}
        rightAction={
          <>
            {isSoldoutReportHeaderReady && (
              <HeaderIconButton aria-label={t('dining__main__report__a11y')} onClick={() => openSoldoutReportModal()}>
                <SoldoutReportIcon />
              </HeaderIconButton>
            )}
            <CafeteriaInfoButton />
          </>
        }
      />
      <div className={styles.page}>
        <div className={styles.page__content} key={date.key}>
          {isMobile ? (
            <MobileCafeteriaPage onReportSoldout={isSoldoutReportCardReady ? openSoldoutReportModal : undefined} />
          ) : (
            <PCCafeteriaPage />
          )}
        </div>
      </div>
    </>
  );
}

interface CafeteriaPageProps {
  serverNowISO: string;
}

function CafeteriaPage({ serverNowISO }: CafeteriaPageProps) {
  return (
    <CafeteriaServerProvider value={{ serverNow: new Date(serverNowISO) }}>
      <Cafeteria />
    </CafeteriaServerProvider>
  );
}

const loadPage = definePageLoad(async ({ search, queryClient }, cacheControl, serverRequest) => {
  const { date } = search;

  // date 쿼리 유무와 무관하게 요청 스냅샷의 시각을 렌더 경로의 "오늘" 기준값으로 쓴다.
  const serverNowISO = serverRequest.now;
  const serverNow = new Date(serverNowISO);
  const currentDate = date ? new Date(Array.isArray(date) ? date[0] : date) : serverNow;

  const convertedDate = convertDateToSimpleString(currentDate);

  await Promise.all([
    queryClient.prefetchQuery(cafeteriaQueries.dinings(convertedDate)),
    queryClient.prefetchQuery(coopshopQueries.cafeteriaInfo()),
  ]);

  cacheControl.enablePublicCache();

  return { serverNowISO };
});

const getPageData = createServerFn({ method: 'GET', strict: { output: false } })
  .validator(validatePageInput)
  .handler(({ data }) => loadPageData(data, loadPage));
const pageLoader = createPageLoader(getPageData, loadPage);

export const Route = createFileRoute('/cafeteria/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ params, deps, context }) => pageLoader({ params, search: deps.search }, context),
  staticData: { hasPageSeo: true },
  component: RouteComponent,
});

function RouteComponent() {
  const props = Route.useLoaderData();
  const page = <CafeteriaPage {...props} />;

  return <Layout mobileHeader="page">{page}</Layout>;
}
