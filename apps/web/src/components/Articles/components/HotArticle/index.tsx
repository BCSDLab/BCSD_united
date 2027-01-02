import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import { articleQueries } from 'api/articles/queries';
import ChevronRight from 'assets/svg/common/chevron-right-icon.svg';
import LoadingSpinner from 'components/feedback/LoadingSpinner';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useMount from 'utils/hooks/state/useMount';

import styles from './HotArticles.module.scss';

const LINK_LIST = [
  {
    title: '코리아텍',
    action: '바로가기',
    url: 'https://www.koreatech.ac.kr/kor',
  },
  {
    title: '아우누리',
    action: '바로가기',
    url: 'https://portal.koreatech.ac.kr/login.jsp?sso=ok',
  },
  {
    title: '새로운 서비스',
    action: '요청하기',
    url: 'https://docs.google.com/forms/d/1VEuxVK9ioVRZN36eb6m0UClyTJwW4lYiKLWcaQw2JzQ/edit',
  },
  {
    title: 'BCSD Lab',
    action: '알아보기',
    url: 'http://bcsdlab.com/',
  },
];

export default function HotArticles() {
  const logger = useLogger();
  const mounted = useMount();
  const isMobile = useMediaQuery();
  const { data: hotArticles, isLoading } = useQuery({
    ...articleQueries.hot(),
    enabled: mounted && !isMobile,
  });

  if (mounted && isMobile) return null;

  return (
    <aside className={styles['hot-article']}>
      <div className={styles['hot-article__list']}>
        <div className={styles['hot-article__title']}>가장 많이 본 게시물</div>
        {!mounted || isLoading || !hotArticles ? (
          <LoadingSpinner size="80" />
        ) : (
          hotArticles.map((article, index) => (
            <Link
              className={styles['hot-article__content']}
              to={ROUTES.ArticlesDetail({ id: String(article.id) })}
              key={article.id + article.board_id}
              onClick={() =>
                logger.actionEventClick({
                  event_name: 'DA2',
                  event_label: 'board__main_notice__notice_detail__popular_post_entry__click',
                  value: String(article.id),
                })
              }
            >
              <span className={styles['hot-article__rank']}>{index + 1}</span>
              <span className={styles['hot-article__item']}>{article.title}</span>
            </Link>
          ))
        )}
      </div>
      <div className={styles.link}>
        {LINK_LIST.map((link) => (
          <a
            className={styles.link__button}
            key={link.url}
            href={link.url}
            onClick={() => {
              logger.actionEventClick({
                event_name: 'DA2',
                event_label: 'board__main_notice__external_link__shortcut_entry__click',
                value: `${link.title} ${link.action}`,
              });
            }}
          >
            <span>
              <strong>{link.title}</strong>
              {link.action}
            </span>
            <ChevronRight width={12} height={12} aria-hidden />
          </a>
        ))}
      </div>
    </aside>
  );
}
