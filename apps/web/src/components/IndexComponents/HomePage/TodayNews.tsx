import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import { todayNewsQuery } from 'api/articles/todayNews.functions';
import type { Headline } from 'api/articles/todayNews.server';
import ArrowRightIcon from 'assets/svg/common/arrow-right-icon.svg';
import NoticeLanguageToggle, { type NoticeLanguage } from 'components/Articles/components/NoticeLanguageToggle';
import { convertArticlesTag } from 'components/Articles/utils/convertArticlesTag';
import ROUTES from 'static/routes';
import useLiveNow from 'utils/hooks/state/useLiveNow';
import { kstDateKey } from 'utils/ts/calendar';

import styles from './TodayNews.module.scss';

const views = new Intl.NumberFormat('ko-KR');

export default function TodayNews() {
  const { data, isError } = useQuery(todayNewsQuery);
  const now = useLiveNow();
  if (isError || !data?.articles.length || now.getTime() >= data.expiresAt || data.date !== kstDateKey(now))
    return null;

  return (
    <section className={styles.news} aria-labelledby="today-news-title">
      <div className={styles.news__header}>
        <h2 className={styles.news__title} id="today-news-title">
          오늘의 주요 소식
        </h2>
        <Link className={styles.news__more} to={ROUTES.Articles()}>
          공지 전체보기 <ArrowRightIcon aria-hidden />
        </Link>
      </div>
      <ol className={styles.list}>
        {data.articles.map((article, index) => (
          <TodayNewsStory key={article.id} article={article} rank={index + 1} />
        ))}
      </ol>
    </section>
  );
}

function TodayNewsStory({ article, rank }: { article: Headline; rank: number }) {
  const [language, setLanguage] = useState<NoticeLanguage>('ko');
  const isEnglish = language === 'en' && !!article.titleEn;
  const summary = isEnglish ? article.summaryEn : article.summary;

  return (
    <li className={styles.list__item}>
      <div className={styles.story}>
        <span className={styles.story__rank} aria-hidden>
          {rank}
        </span>
        <div className={styles.story__body}>
          <div className={styles.story__meta}>
            <span>{convertArticlesTag(article.boardId).slice(1, -1)}</span>
            <span>조회 {views.format(article.hit)}회</span>
            {article.titleEn && <NoticeLanguageToggle language={language} onChange={setLanguage} />}
          </div>
          <Link className={styles.story__link} to={ROUTES.ArticlesDetail({ id: String(article.id) })} preload={false}>
            <strong className={styles.story__title} lang={isEnglish ? 'en' : 'ko'}>
              {isEnglish ? article.titleEn : article.title}
            </strong>
            {summary && (
              <p className={styles.story__summary} lang={isEnglish ? 'en' : 'ko'}>
                <span className={styles.story__label}>{isEnglish ? 'AI summary' : 'AI 요약'}</span>
                {summary}
              </p>
            )}
          </Link>
        </div>
      </div>
    </li>
  );
}
