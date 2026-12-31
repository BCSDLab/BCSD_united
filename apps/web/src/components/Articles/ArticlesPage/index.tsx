import type { ReactNode } from 'react';
import { Link } from '@tanstack/react-router';

import HotArticles from 'components/Articles/components/HotArticle';
import ROUTES from 'static/routes';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import useScrollToTop from 'utils/hooks/ui/useScrollToTop';

import styles from './ArticlesPage.module.scss';

interface ArticlesPageLayoutProps {
  children: ReactNode;
  mobileTabMenu?: ReactNode;
  titleAs?: 'h1' | 'div';
}

export default function ArticlesPageLayout({
  children,
  mobileTabMenu,
  titleAs: Title = 'h1',
}: ArticlesPageLayoutProps) {
  useScrollToTop();

  const isMobile = useMediaQuery();

  return (
    <div className={styles.template}>
      <div className={styles.content}>
        {!isMobile && (
          <div className={styles.header}>
            <Link to={ROUTES.Articles()}>
              <Title className={styles.header__title}>게시판</Title>
            </Link>
          </div>
        )}
        {mobileTabMenu}
        <div className={styles['list-scroll']}>{children}</div>
      </div>

      <div className={styles.aside}>
        <HotArticles />
      </div>
    </div>
  );
}
