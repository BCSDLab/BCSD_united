import { useState } from 'react';
import { noticeBodyVersion } from '@koin/notice-source';
import { traceOperation } from '@koin/telemetry/runtime';
import { createFileRoute, notFound } from '@tanstack/react-router';
import { createServerFn } from '@tanstack/react-start';

import { getArticle, getHotArticles } from 'api/articles';
import { isPublicNoticeBoard, type ArticleResponseWithNew, type HotArticle } from 'api/articles/entity';
import { getNoticeCache } from 'api/articles/noticeCache.functions';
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
import { ARTICLE_DETAIL_EDGE_CACHE_SECONDS, withStaticFetchRetry } from 'utils/ts/edgeCache';
import { isNotFoundKoinError } from 'utils/ts/httpError';
import { parseQueryId } from 'utils/ts/parseServerSideParams';

import styles from './notice-detail.module.scss';

function ArticlesDetailPage({
  article,
  hotArticles,
  noticeCache,
}: {
  article: ArticleResponseWithNew;
  hotArticles?: HotArticle[];
  noticeCache: NoticeCache | null;
}) {
  const [language, setLanguage] = useState<NoticeLanguage>('ko');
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
        <ArticleAiSummary articleId={article.id} aiSummary={article.ai_summary} />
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
    const [hotArticles, noticeCache] = await Promise.all([
      withStaticFetchRetry('article.hot', () => getHotArticles()).catch(() => []),
      isPublicNoticeBoard(article.board_id)
        ? noticeBodyVersion(article.content).then((bodyVersion) =>
            getNoticeCache({
              data: {
                id: article.id,
                boardId: article.board_id,
                title: article.title,
                sourceVersion: article.translation_source_version,
                bodyVersion,
              },
            }),
          )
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
        isNew: isNewArticle(article.registered_at, serverTime),
      }),
    );

    cacheControl.enablePublicCache(`public, s-maxage=${ARTICLE_DETAIL_EDGE_CACHE_SECONDS}, stale-while-revalidate=300`);

    return { article: articleWithNew, hotArticles: hotArticles ?? [], noticeCache };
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
