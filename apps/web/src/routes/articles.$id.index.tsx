import { useState } from 'react';
import { noticeCacheKeys } from '@koin/notice-source';
import { traceOperation } from '@koin/telemetry/runtime';
import { skipToken, useQuery } from '@tanstack/react-query';
import { createFileRoute, notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import { getArticle, getHotArticles } from 'api/articles';
import { isPublicNoticeBoard, type ArticleResponseWithNew, type HotArticle } from 'api/articles/entity';
import { getNoticeCache, type NoticeCacheRequest } from 'api/articles/noticeCache.functions';
import type { NoticeCache } from 'api/articles/noticeCache.server';
import ArticlesPageLayout from 'components/Articles/ArticlesPage';
import ArticleAiSummary from 'components/Articles/components/ArticleAiSummary';
import ArticleContent from 'components/Articles/components/ArticleContent';
import ArticleHeader from 'components/Articles/components/ArticleHeader';
import MobileArticleDetailFooter from 'components/Articles/components/MobileArticleDetailFooter';
import NoticeLanguageToggle, { type NoticeLanguage } from 'components/Articles/components/NoticeLanguageToggle';
import NoticeSummary from 'components/Articles/components/NoticeSummary';
import { isNewArticle } from 'components/Articles/utils/setArticleRegisteredDate';
import { SSRLayout } from 'components/layout';
import Seo from 'components/seo/Seo';
import { loadPageData, validatePageInput } from 'utils/ssr/pageData';
import { createPageLoader, definePageLoad } from 'utils/ssr/pageLoader';
import { toKoreanCalendarDate } from 'utils/ts/calendar';
import { ARTICLE_DETAIL_EDGE_CACHE_SECONDS, withStaticFetchRetry } from 'utils/ts/edgeCache';
import { isNotFoundKoinError } from 'utils/ts/httpError';
import { parseQueryId } from 'utils/ts/parseServerSideParams';

import styles from './notice-detail.module.scss';

function ArticlesDetailPage({
  article,
  hotArticles,
  noticeCache: initialCache,
  pendingNotice,
}: {
  article: ArticleResponseWithNew;
  hotArticles?: HotArticle[];
  noticeCache: NoticeCache | null;
  pendingNotice: NoticeCacheRequest | null;
}) {
  const [language, setLanguage] = useState<NoticeLanguage>('ko');
  // 상세 API를 다시 호출하면 조회수가 올라간다. 처음 연 원문과 일치하는 캐시만 최대 5분간 확인한다.
  const { data: refreshed } = useQuery({
    queryKey: ['articles', 'notice-cache', pendingNotice],
    queryFn: pendingNotice ? () => getNoticeCache({ data: pendingNotice }) : skipToken,
    initialData: pendingNotice ? initialCache : null,
    staleTime: 15_000,
    enabled: ({ state }) =>
      !!pendingNotice && !state.data?.english && state.dataUpdateCount + state.errorUpdateCount < 20,
    refetchInterval: 15_000,
    retry: false,
  });
  const noticeCache = refreshed ?? initialCache;
  const english = language === 'en' ? noticeCache?.english : null;
  const isNotice = isPublicNoticeBoard(article.board_id);
  const showOriginalSummary =
    !isNotice || (!noticeCache?.english && (!noticeCache?.koreanSummary || article.ai_summary.status === 'SUCCESS'));
  const summary = english
    ? english.summary
    : (noticeCache?.koreanSummary ?? (article.ai_summary.status === 'SUCCESS' ? article.ai_summary.items : null));
  const contentLanguage = english ? 'en' : 'ko';

  return (
    <ArticlesPageLayout titleAs="div">
      <Seo title={`${article.title} | 코인`} type="article" />
      {noticeCache?.english && (
        <div className={styles.language}>
          <NoticeLanguageToggle language={language} onChange={setLanguage} />
        </div>
      )}
      <ArticleHeader
        boardId={article.board_id}
        title={english?.title ?? article.title}
        language={isNotice ? contentLanguage : undefined}
        registeredAt={article.registered_at}
        author={article.author}
        hit={article.hit}
        isNew={article.isNew}
      />
      {showOriginalSummary ? (
        <ArticleAiSummary articleId={article.id} aiSummary={article.ai_summary} awaitingNotice={!!pendingNotice} />
      ) : (
        summary && <NoticeSummary items={summary} language={english ? 'en' : 'ko'} />
      )}
      <ArticleContent
        content={english?.content ?? article.content}
        attachments={article.attachments}
        language={isNotice ? contentLanguage : undefined}
      />
      <MobileArticleDetailFooter prevId={article.prev_id} nextId={article.next_id} hotArticles={hotArticles} />
    </ArticlesPageLayout>
  );
}

const loadPage = definePageLoad(async ({ params }, cacheControl, serverRequest) => {
  const { id } = params;
  if (parseQueryId(id) === null) {
    cacheControl.enablePublicCache(`public, s-maxage=${ARTICLE_DETAIL_EDGE_CACHE_SECONDS}, stale-while-revalidate=300`);
    throw notFound();
  }

  try {
    const article = await withStaticFetchRetry('article.detail', () => getArticle(id));
    const [hotArticles, notice] = await Promise.all([
      withStaticFetchRetry('article.hot', () => getHotArticles()).catch(() => []),
      isPublicNoticeBoard(article.board_id)
        ? noticeCacheKeys(article.title, article.content).then(async (keys) => {
            const data = {
              id: article.id,
              boardId: article.board_id,
              title: article.title,
              sourceVersion: article.translation_source_version,
              ...keys,
            };

            return { data, cache: await getNoticeCache({ data }) };
          })
        : Promise.resolve(null),
    ]);
    const serverTime = new Date(serverRequest.now);

    const articleWithNew = traceOperation(
      {
        name: 'Transform article detail',
        op: 'koin.isr.transform',
        onlyIfParent: true,
        attributes: { 'isr.resource': 'article.detail' },
      },
      (): ArticleResponseWithNew => ({
        ...article,
        isNew: isNewArticle(article.registered_at, toKoreanCalendarDate(serverTime)),
      }),
    );

    // 새 공지의 첫 조회가 요약·번역보다 빨라도 준비 중인 화면을 10분 동안 저장하지 않는다.
    const noticeCache = notice?.cache ?? null;
    const pendingNotice = articleWithNew.isNew && notice && !noticeCache?.english ? notice.data : null;
    cacheControl.enablePublicCache(
      pendingNotice
        ? 'public, s-maxage=30'
        : `public, s-maxage=${ARTICLE_DETAIL_EDGE_CACHE_SECONDS}, stale-while-revalidate=300`,
    );

    return { article: articleWithNew, hotArticles: hotArticles ?? [], noticeCache, pendingNotice };
  } catch (error) {
    if (isNotFoundKoinError(error)) {
      cacheControl.enablePublicCache(
        `public, s-maxage=${ARTICLE_DETAIL_EDGE_CACHE_SECONDS}, stale-while-revalidate=300`,
      );
      throw notFound();
    }
    throw error;
  }
});

const getPageData = createServerFn({ method: 'GET', strict: { output: false } })
  .validator(validatePageInput)
  .handler(({ data }) => loadPageData(data, loadPage));
const pageLoader = createPageLoader(getPageData, loadPage);

export const Route = createFileRoute('/articles/$id/')({
  staticData: { hasPageSeo: true },
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  loaderDeps: ({ search }) => ({ search }),
  loader: ({ params, deps, context }) => pageLoader({ params, search: deps.search }, context),
  component: RouteComponent,
});

function RouteComponent() {
  const pageData = Route.useLoaderData();
  const page = <ArticlesDetailPage key={pageData.article.id} {...pageData} />;

  return <SSRLayout>{page}</SSRLayout>;
}
