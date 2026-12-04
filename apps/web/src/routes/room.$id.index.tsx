import { useQuery } from '@tanstack/react-query';
import { createFileRoute, notFound, redirect } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import type { LandDetailResponse } from 'api/room/entity';
import { roomQueries } from 'api/room/queries';
import SleepIcon from 'assets/svg/common/sleep-bbico.svg';
import MobilePageHeader from 'components/layout/MobilePageHeader';
import { MobileOnlyPage } from 'components/layout/ResponsivePage';
import { RoomRentBadge } from 'components/Room/components/RoomCard/RoomCardContent';
import RoomDetailImg from 'components/Room/components/RoomDetailImg';
import RoomDetailInfo from 'components/Room/components/RoomDetailInfo';
import RoomDetailMap from 'components/Room/components/RoomDetailMap';
import useRoomDetail from 'components/Room/RoomDetailPage/hooks/useRoomDetail';
import useRoomBack from 'components/Room/RoomPage/hooks/useRoomBack';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import { isMobileView } from 'utils/hooks/layout/useMobileView';
import useScrollToTop from 'utils/hooks/ui/useScrollToTop';
import { stringifySearch } from 'utils/routing/search';
import { loadPageData, validatePageInput } from 'utils/ssr/pageData';
import { createPageLoader, definePageLoad } from 'utils/ssr/pageLoader';
import { ROOM_EDGE_CACHE_SECONDS, withStaticFetchRetry } from 'utils/ts/edgeCache';
import { isNotFoundKoinError } from 'utils/ts/httpError';

import styles from 'pages/room/[id]/RoomDetailPage.module.scss';

interface RoomDetailPageProps {
  readonly id: string;
}

function MobileRoomDetail({ room }: { room: LandDetailResponse }) {
  const { data: roomList } = useQuery(roomQueries.list());
  const logger = useLogger();
  const summary = roomList?.lands?.find((land) => land.id === room.id);
  const phone = room.phone?.trim();

  return (
    <main className={styles.mobile}>
      <div className={styles.mobile__heading}>
        {(summary?.is_monthly_available || summary?.is_charter_available) && (
          <div className={styles.mobile__badges}>
            {summary.is_monthly_available && <RoomRentBadge type="monthly" />}
            {summary.is_charter_available && <RoomRentBadge type="charter" />}
          </div>
        )}
        <h2 className={styles.mobile__name}>{room.name}</h2>
      </div>
      {room.image_urls?.length ? (
        <RoomDetailImg imgUrl={room.image_urls} />
      ) : (
        <div className={styles.mobile__empty}>
          <SleepIcon aria-hidden />
          <p>이미지 준비 중입니다.</p>
        </div>
      )}
      <div className={styles.mobile__content}>
        <section className={styles.mobile__info}>
          <h2>원룸 정보</h2>
          <RoomDetailInfo size={room.size} roomType={room.room_type} />
        </section>
        <section className={styles.mobile__info}>
          <h2>위치 정보</h2>
          <RoomDetailMap latitude={room.latitude} longitude={room.longitude} address={room.address} />
        </section>
      </div>
      <div className={styles.mobile__contact}>
        <div className={styles.mobile__phone}>
          <span>연락처</span>
          <p>{phone || '연락처가 비어 있습니다.'}</p>
        </div>
        {phone && (
          <a
            href={`tel:${phone}`}
            className={styles.mobile__call}
            onClick={() =>
              logger.actionEventClick({
                event_name: 'DA1',
                event_label: 'real_estate__room_detail__contact__call__click',
                value: '전화 문의하기',
              })
            }
          >
            전화 문의하기
          </a>
        )}
      </div>
    </main>
  );
}

function RoomDetailPage({ id }: RoomDetailPageProps) {
  const { roomDetail } = useRoomDetail(id);
  const handleBack = useRoomBack('room_detail', ROUTES.Room());
  useScrollToTop();

  return (
    <>
      <MobilePageHeader title="복덕방" className={styles['mobile-header']} onBack={handleBack} />
      {roomDetail && <MobileRoomDetail room={roomDetail} />}
    </>
  );
}

const roomPanelHref = (id: string) => ROUTES.Room() + stringifySearch({ roomId: id });

const loadPage = definePageLoad(async ({ params, queryClient }, cacheControl, serverRequest) => {
  const { id } = params;
  if (!id) {
    cacheControl.enablePublicCache(`public, s-maxage=${ROOM_EDGE_CACHE_SECONDS}, stale-while-revalidate=300`);
    throw notFound();
  }

  try {
    await withStaticFetchRetry('room.detail', () => queryClient.fetchQuery(roomQueries.detail(id)));
  } catch (error) {
    if (isNotFoundKoinError(error)) {
      cacheControl.enablePublicCache(`public, s-maxage=${ROOM_EDGE_CACHE_SECONDS}, stale-while-revalidate=300`);
      throw notFound();
    }
    throw error;
  }

  if (!isMobileView(serverRequest.device)) {
    throw redirect({ href: roomPanelHref(id), statusCode: 302 });
  }

  cacheControl.enablePublicCache(`public, s-maxage=${ROOM_EDGE_CACHE_SECONDS}, stale-while-revalidate=300`);

  return { id };
});

const getPageData = createServerFn({ method: 'GET', strict: { output: false } })
  .validator(validatePageInput)
  .handler(({ data }) => loadPageData(data, loadPage));
const pageLoader = createPageLoader(getPageData, loadPage);

export const Route = createFileRoute('/room/$id/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ params, deps, context }) => pageLoader({ params, search: deps.search }, context),
  component: RouteComponent,
});

function RouteComponent() {
  const { id, serverRequest } = Route.useLoaderData();

  return (
    <MobileOnlyPage device={serverRequest.device} desktopHref={roomPanelHref(id)} className={styles.layout}>
      <RoomDetailPage id={id} />
    </MobileOnlyPage>
  );
}
