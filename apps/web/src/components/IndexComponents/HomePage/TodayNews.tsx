import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import { todayNewsQuery } from 'api/articles/todayNews.functions';
import ArrowRightIcon from 'assets/svg/common/arrow-right-icon.svg';
import { convertArticlesTag } from 'components/Articles/utils/convertArticlesTag';
import ROUTES from 'static/routes';
import useLiveNow from 'utils/hooks/state/useLiveNow';
import { kstDateKey } from 'utils/ts/calendar';

import styles from './TodayNews.module.scss';

const views = new Intl.NumberFormat('ko-KR');

export default function TodayNews() {
  const { data, isError } = useQuery(todayNewsQuery);
  const now = useLiveNow();
  if (isError || !data?.articles.length || data.date !== kstDateKey(now)) return null;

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
          <li className={styles.list__item} key={article.id}>
            <Link className={styles.story} to={ROUTES.ArticlesDetail({ id: String(article.id) })} preload={false}>
              <span className={styles.story__rank} aria-hidden>
                {index + 1}
              </span>
              <div className={styles.story__body}>
                <div className={styles.story__meta}>
                  <span>{convertArticlesTag(article.boardId).slice(1, -1)}</span>
                  <span>조회 {views.format(article.hit)}회</span>
                </div>
                <strong className={styles.story__title}>{article.title}</strong>
                {article.summary && (
                  <p className={styles.story__summary}>
                    <span className={styles.story__label}>AI 요약</span>
                    {article.summary}
                  </p>
                )}
              </div>
            </Link>
          </li>
        ))}
      </ol>
    </section>
  );
}
