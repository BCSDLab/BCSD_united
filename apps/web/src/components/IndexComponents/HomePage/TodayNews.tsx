import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import { todayNewsQuery } from 'api/articles/todayNews.functions';
import ArrowRightIcon from 'assets/svg/common/arrow-right-icon.svg';
import NoticeLanguageToggle, { type NoticeLanguage } from 'components/Articles/components/NoticeLanguageToggle';
import ROUTES from 'static/routes';

import styles from './TodayNews.module.scss';

const views = new Intl.NumberFormat('ko-KR');
const issueDate = {
  ko: new Intl.DateTimeFormat('ko-KR', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' }),
  en: new Intl.DateTimeFormat('en-US', { month: 'long', day: 'numeric', timeZone: 'Asia/Seoul' }),
};

export default function TodayNews() {
  const { data, isError } = useQuery(todayNewsQuery);
  const [language, setLanguage] = useState<NoticeLanguage>('ko');
  if (isError || !data) return null;
  const english = language === 'en';
  const heading = data.isToday
    ? { ko: '오늘의 주요 소식', en: 'Today’s highlights' }
    : { ko: '최근 주요 소식', en: 'Latest highlights' };

  return (
    <section className={styles.news} aria-labelledby="today-news-title" lang={language}>
      <div className={styles.news__header}>
        <h2 className={styles.news__title} id="today-news-title">
          {heading[language]}
        </h2>
        <Link className={styles.news__more} to={ROUTES.Articles()}>
          {english ? 'All notices' : '공지 전체보기'} <ArrowRightIcon aria-hidden />
        </Link>
      </div>
      <article className={styles.issue} aria-labelledby="daily-headline" key={data.date}>
        <header className={styles.issue__header}>
          <div className={styles.issue__byline}>
            <time dateTime={data.date}>{issueDate[language].format(new Date(data.date))}</time>
            <span>{english ? 'AI brief' : 'AI 브리핑'}</span>
          </div>
          <NoticeLanguageToggle language={language} onChange={setLanguage} />
        </header>
        <h3 className={styles.issue__headline} id="daily-headline">
          {english ? data.titleEn : data.title}
        </h3>
        <p className={styles.issue__body}>{english ? data.bodyEn : data.body}</p>
        <details className={styles.sources}>
          <summary className={styles.sources__toggle}>
            {english
              ? `Sources (${data.sources.length}) · Awoonuri views`
              : `원문 공지 ${data.sources.length}건 · 아우누리 조회수 기준`}
            <ArrowRightIcon aria-hidden />
          </summary>
          <ul>
            {data.sources.map((source) => (
              <li key={source.id}>
                <Link
                  className={styles.sources__link}
                  to={ROUTES.ArticlesDetail({ id: String(source.id) })}
                  preload={false}
                >
                  <span>{english ? source.titleEn : source.title}</span>
                  <span className={styles.sources__views}>
                    {english
                      ? `${views.format(source.hit)} ${source.hit === 1 ? 'view' : 'views'}`
                      : `조회 ${views.format(source.hit)}회`}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </details>
      </article>
    </section>
  );
}
