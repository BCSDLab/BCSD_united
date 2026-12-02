import { useEffect } from 'react';
import { useSuspenseQuery } from '@tanstack/react-query';
import { createFileRoute, useNavigate, useRouter, notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import { articleQueries } from 'api/articles/queries';
import ChatIcon from 'assets/svg/Articles/chat.svg';
import ReportIcon from 'assets/svg/Articles/report.svg';
import CategoryBadge from 'components/Articles/components/CategoryBadge';
import HotArticles from 'components/Articles/components/HotArticle';
import { useArticlesLogger } from 'components/Articles/hooks/useArticlesLogger';
import useLostItemLabels from 'components/Articles/hooks/useLostItemLabels';
import DeleteModal from 'components/Articles/LostItemDetailPage/components/DeleteModal';
import DisplayImage from 'components/Articles/LostItemDetailPage/components/DisplayImage';
import FoundChip from 'components/Articles/LostItemDetailPage/components/FoundChip';
import FoundModal from 'components/Articles/LostItemDetailPage/components/FoundModal';
import FoundToggle from 'components/Articles/LostItemDetailPage/components/FoundToggle';
import LatestLostItemList from 'components/Articles/LostItemDetailPage/components/LatestLostItemList';
import LostItemSEO from 'components/Articles/LostItemDetailPage/components/LostItemSEO';
import ReportModal from 'components/Articles/LostItemDetailPage/components/ReportModal';
import usePostFoundLostItem from 'components/Articles/LostItemDetailPage/hooks/usePostFoundLostItem';
import usePostLostItemChatroom from 'components/Articles/LostItemDetailPage/hooks/usePostLostItemChatroom';
import { SSRLayout } from 'components/layout';
import LoginRequiredModal from 'components/modal/LoginRequiredModal';
import TranslateButton from 'components/translation/TranslateButton';
import useContentTranslation, { translationSource } from 'components/translation/useContentTranslation';
import { isKoinError } from 'interfaces/APIError';
import ROUTES from 'static/routes';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useModalPortal from 'utils/hooks/layout/useModalPortal';
import useBooleanState from 'utils/hooks/state/useBooleanState';
import useIsLoggedIn from 'utils/hooks/state/useIsLoggedIn';
import useScrollToTop from 'utils/hooks/ui/useScrollToTop';
import { loadPageData, validatePageInput } from 'utils/ssr/pageData';
import { createPageLoader, definePageLoad } from 'utils/ssr/pageLoader';
import { isNotFoundKoinError } from 'utils/ts/httpError';
import { parseQueryId } from 'utils/ts/parseServerSideParams';

import styles from 'pages/lost-item/[id]/LostItemDetailPage.module.scss';

interface LostItemDetailPageProps {
  articleId: number;
}

function LostItemDetailPage({ articleId }: LostItemDetailPageProps) {
  useScrollToTop();
  const router = useRouter();
  const routeNavigate = useNavigate();
  const isMobile = useMediaQuery();
  const portalManager = useModalPortal();
  const isLoggedIn = useIsLoggedIn();
  const labels = useLostItemLabels();

  const { data: article } = useSuspenseQuery(articleQueries.lostItemDetail(isLoggedIn, articleId));
  const { mutateAsync: searchChatroom } = usePostLostItemChatroom();
  const { mutate: toggleFound, isPending: isToggling } = usePostFoundLostItem(articleId);
  const {
    logFindUserDeleteClick,
    logItemPostReportClick,
    logLostItemMessageLoginRequest,
    logLostItemStateChange,
    logLostItemFound,
    logLostItemModify,
    logItemMessageSend,
  } = useArticlesLogger();

  const [isDeleteModalOpen, openDeleteModal, closeDeleteModal] = useBooleanState(false);
  const [isReportModalOpen, openReportModal, closeReportModal] = useBooleanState(false);
  const [isFoundModalOpen, openFoundModal, closeFoundModal] = useBooleanState(false);

  // 데스크톱에서 신고 모달을 연 채로 모바일 폭이 되면, 모바일 전용 신고 페이지로 넘긴다.
  useEffect(() => {
    if (isReportModalOpen && isMobile) {
      closeReportModal();
      routeNavigate({ href: ROUTES.LostItemReport({ id: String(articleId) }) });
    }
  }, [isReportModalOpen, isMobile, closeReportModal, routeNavigate, articleId]);

  const {
    category,
    found_place,
    found_date,
    content,
    author,
    images,
    registered_at,
    type,
    is_found,
    is_mine,
    organization,
  } = article;
  const mobileTypeLabel = labels.type(type);
  const typeLabel = `[${mobileTypeLabel}]`;

  const translation = useContentTranslation<{ found_place: string; content: string }>({
    resourceType: 'LOST_ITEM',
    resourceId: articleId,
    translatePath: `/articles/lost-item/${articleId}/translations`,
    sourceVersion: article.translation_source_version,
    source: translationSource(
      articleQueries.lostItemDetail(isLoggedIn, articleId),
      (data) => data.translation_source_version,
    ),
    logLabels: {
      request: 'board__lost_item_detail__translation__request__click',
      original: 'board__lost_item_detail__translation__original__click',
    },
  });
  // 번역을 보여주는 동안에만 습득 장소와 내용을 번역문으로 바꾼다
  const shownPlace = translation.translated?.found_place ?? found_place;
  const shownContent = translation.translated?.content ?? content;

  const requireLogin = (
    modalTitle: string,
    onSuccess: () => void,
    logCallbacks?: { onLogin?: () => void; onCancel?: () => void },
  ) => {
    if (isLoggedIn) {
      onSuccess();

      return;
    }
    portalManager.open((portalOption) => (
      <LoginRequiredModal
        title={modalTitle}
        description="로그인 후 이용해주세요."
        onClose={portalOption.close}
        onLoginClick={logCallbacks?.onLogin}
        onCancelClick={logCallbacks?.onCancel}
      />
    ));
  };

  const handleToggleFound = () => {
    logLostItemStateChange(type === 'FOUND' ? '습득물' : '분실물');
    openFoundModal();
  };

  const handleFoundModalConfirm = () => {
    logLostItemFound(type === 'FOUND' ? '습득물' : '분실물');
    toggleFound();
    closeFoundModal();
  };

  const handleModifyButtonClick = () => {
    logLostItemModify(type === 'FOUND' ? '습득물' : '분실물');
    routeNavigate({ href: ROUTES.LostItemEdit({ id: String(articleId) }) });
  };

  const handleDeleteButtonClick = () => {
    logFindUserDeleteClick(type === 'FOUND' ? '습득물' : '분실물');
    openDeleteModal();
  };

  const handleReportClick = () => {
    requireLogin('게시글을 신고 하려면', () => {
      logItemPostReportClick();
      if (isMobile) {
        routeNavigate({ href: ROUTES.LostItemReport({ id: String(articleId) }) });

        return;
      }
      openReportModal();
    });
  };

  const handleChatroomButtonClick = () => {
    logItemMessageSend(type === 'FOUND' ? '습득물 쪽지 보내기' : '분실물 쪽지 보내기');
    requireLogin(
      '쪽지를 보내려면',
      async () => {
        const chatroomInfo = await searchChatroom(articleId);
        routeNavigate({
          href: ROUTES.LostItemChat({ articleId: String(articleId), chatRoomId: String(chatroomInfo.chat_room_id) }),
        });
      },
      {
        onLogin: () => logLostItemMessageLoginRequest('로그인하기'),
        onCancel: () => logLostItemMessageLoginRequest('닫기'),
      },
    );
  };

  return (
    <>
      <LostItemSEO article={article} />

      <div className={styles.page}>
        <div className={styles.page__content}>
          <div className={styles.page__title}>분실물</div>
          <div className={styles.header}>
            <div className={styles.header__top}>
              <div className={styles.header__title}>
                <span className={styles.header__type}>{isMobile ? mobileTypeLabel : typeLabel}</span>
                <CategoryBadge category={category} isMobile={isMobile} className={styles.header__category} />
                <span className={styles.header__location}>
                  <span className={styles.header__place} title={shownPlace}>
                    {shownPlace}
                  </span>
                  <span className={styles.header__divider}>|</span>
                  <span className={styles.header__dateText}>{found_date}</span>
                </span>
              </div>
              <FoundChip isFound={is_found} size={isMobile ? 'xs' : 'large'} />
            </div>
            <div className={styles.header__info}>
              <div className={styles.header__author}>{author}</div>
              <div className={styles.header__date}>{registered_at}</div>
              {translation.canTranslate && (
                <TranslateButton
                  state={translation.state}
                  onClick={translation.toggle}
                  className={styles.header__translate}
                />
              )}
            </div>
          </div>
          <div className={styles.article}>
            <DisplayImage key={articleId} images={images} />
            <div className={styles.article__content}>{shownContent}</div>
            {organization && (
              <div className={styles.article__guide}>
                <p>분실물 수령을 희망하시는 분은 재실 시간 내에</p>
                <p>
                  <strong>{organization.location}</strong>로 방문해 주시기 바랍니다.
                </p>
                <p>재실 시간은 공지 사항을 참고해 주시기 바랍니다.</p>
              </div>
            )}
            <div className={styles['actions-wrapper']}>
              {is_mine && !is_found && <FoundToggle onToggle={handleToggleFound} disabled={isToggling} type={type} />}
              <div className={styles.actions}>
                <button className={styles.actions__button} onClick={() => router.history.back()} type="button">
                  목록
                </button>
                <div className={styles.actions__group}>
                  {is_mine ? (
                    <>
                      {!is_found && (
                        <button className={styles.actions__button} onClick={handleModifyButtonClick} type="button">
                          수정
                        </button>
                      )}
                      <button className={styles.actions__button} onClick={handleDeleteButtonClick} type="button">
                        삭제
                      </button>
                    </>
                  ) : (
                    <>
                      {author !== '탈퇴한 사용자' && (
                        <button type="button" className={styles.actions__button} onClick={handleChatroomButtonClick}>
                          <ChatIcon />
                          <span>쪽지 보내기</span>
                        </button>
                      )}
                      {author !== '총학생회' && (
                        <button className={styles.actions__button} type="button" onClick={handleReportClick}>
                          <ReportIcon />
                          {!isMobile && <span>신고</span>}
                        </button>
                      )}
                    </>
                  )}
                </div>
              </div>
            </div>
          </div>
          <LatestLostItemList />
        </div>
        <HotArticles />
        {isReportModalOpen && <ReportModal articleId={articleId} closeReportModal={closeReportModal} />}
        {isDeleteModalOpen && <DeleteModal articleId={articleId} closeDeleteModal={closeDeleteModal} />}
        {isFoundModalOpen && (
          <FoundModal onConfirm={handleFoundModalConfirm} onClose={closeFoundModal} isPending={isToggling} />
        )}
      </div>
    </>
  );
}

const loadPage = definePageLoad(async ({ params, queryClient }, cacheControl, serverRequest) => {
  const articleId = parseQueryId(params.id);
  if (articleId === null) throw notFound();

  const latestLostItemParams = { limit: 10, sort: 'LATEST' as const };

  try {
    await Promise.all([
      queryClient.fetchQuery(articleQueries.lostItemDetail(serverRequest.isLoggedIn, articleId)),
      queryClient.prefetchInfiniteQuery(
        articleQueries.lostItemInfiniteList(serverRequest.isLoggedIn, latestLostItemParams),
      ),
    ]);
  } catch (error) {
    // 숫자 ID가 다른 게시판 글을 가리키면 API가 400을 반환하며, 분실물 URL에는 해당 자원이 없다.
    if (isNotFoundKoinError(error) || (isKoinError(error) && error.status === 400)) throw notFound();
    throw error;
  }

  if (!serverRequest.isLoggedIn) {
    cacheControl.enablePublicCache();
  }

  return {
    articleId,
  };
});

const getPageData = createServerFn({ method: 'GET', strict: { output: false } })
  .validator(validatePageInput)
  .handler(({ data }) => loadPageData(data, loadPage));
const pageLoader = createPageLoader(getPageData, loadPage);

export const Route = createFileRoute('/lost-item/$id/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ params, deps, context }) => pageLoader({ params, search: deps.search }, context),
  staticData: { hasPageSeo: true },
  component: RouteComponent,
});

function RouteComponent() {
  const props = Route.useLoaderData();
  const page = <LostItemDetailPage {...props} />;

  return <SSRLayout>{page}</SSRLayout>;
}
