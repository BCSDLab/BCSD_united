import { useState } from 'react';
import { cn } from '@bcsdlab/utils';
import { Link, useLocation } from '@tanstack/react-router';

import LoginRequiredModal from 'components/modal/LoginRequiredModal';
import type { Portal } from 'components/modal/Modal/PortalProvider';
import KoinLogo from 'components/ui/KoinLogo';
import type { SubmenuTitle } from 'static/category';
import { DESKTOP_NAVIGATION, type DesktopCategory } from 'static/desktopNavigation';
import { I18N_ENABLED } from 'static/language';
import ROUTES from 'static/routes';
import { IS_STAGE } from 'static/url';
import { getShortcutLog } from 'utils/hooks/analytics/shortcutLoggingMap';
import useLogger from 'utils/hooks/analytics/useLogger';
import { useSessionLogger } from 'utils/hooks/analytics/useSessionLogger';
import { useLogout } from 'utils/hooks/auth/useLogout';
import useModalPortal from 'utils/hooks/layout/useModalPortal';
import useIsLoggedIn from 'utils/hooks/state/useIsLoggedIn';
import { isomorphicSessionStorage } from 'utils/ts/env';
import getElapsedSeconds from 'utils/ts/getElapsedSeconds';

import LanguageDropdown from './LanguageDropdown';
import styles from './PCHeader.module.scss';

interface PCHeaderProps {
  openModal: () => void;
}

export default function PCHeader({ openModal }: PCHeaderProps) {
  const [activeCategory, setActiveCategory] = useState<DesktopCategory | null>(null);
  const activeCategoryIndex = DESKTOP_NAVIGATION.findIndex((category) => category === activeCategory);

  const logout = useLogout();
  const logger = useLogger();
  const sessionLogger = useSessionLogger();
  const portalManager = useModalPortal();
  const routeLocation = useLocation();
  const { href: asPath } = routeLocation;
  const pathname = asPath.split('?')[0] || '/';
  const search = asPath.includes('?') ? `?${asPath.split('?')[1]}` : '';
  const isLoggedin = useIsLoggedIn();

  const logShortcut = (title: SubmenuTitle) => {
    const shortcutLog = getShortcutLog(title, 'header');

    if (shortcutLog) {
      logger.actionEventClick(shortcutLog);

      if (pathname === ROUTES.GraduationCalculator()) {
        logger.actionEventClick({
          team: 'USER',
          event_label: 'graduation_calculator_back',
          value: `탈출_헤더_${title}`,
        });
      }
    }
  };

  const escapeByLogo = () => {
    if (pathname === ROUTES.Timetable()) {
      logger.actionEventClick({
        team: 'USER',
        event_label: 'timetable_back',
        value: '로고',
        previous_page: '시간표',
        current_page: '메인',
        duration_time: getElapsedSeconds('enterTimetablePage'),
      });
    }
    if (pathname.includes(ROUTES.Store()) && search.includes('state')) {
      logger.actionEventClick({
        event_name: 'DA1',
        event_label: 'shop__shop_detail__navigation__back__click',
        value: '로고',
        current_page: isomorphicSessionStorage.getItem('cameFrom') || '전체보기',
        duration_time: getElapsedSeconds('enter_storeDetail'),
      });
    }
    if (pathname.includes(ROUTES.GraduationCalculator())) {
      logger.actionEventClick({
        team: 'USER',
        event_label: 'graduation_calculator_back',
        value: '탈출_로고',
      });
    }
  };

  const escapeByheader = (title: '정보수정' | '로그아웃') => {
    if (pathname === ROUTES.GraduationCalculator()) {
      logger.actionEventClick({
        team: 'USER',
        event_label: 'graduation_calculator_back',
        value: `탈출_헤더_${title}`,
      });
    }
  };

  const openLoginModal = () => {
    portalManager.open((portalOption: Portal) => (
      <LoginRequiredModal title="쪽지를 사용하기" description="로그인 후 이용해주세요." onClose={portalOption.close} />
    ));
  };

  const handleMenuClick = (e: React.MouseEvent<HTMLAnchorElement>, title: SubmenuTitle) => {
    logShortcut(title);
    if (!isLoggedin && title === '쪽지') {
      e.preventDefault();
      openLoginModal();
    }

    if (document.activeElement instanceof HTMLElement) {
      document.activeElement.blur();
    }
    setActiveCategory(null);
  };

  const handleMenuKeyDown = (event: React.KeyboardEvent<HTMLElement>) => {
    if (event.key === 'Escape') {
      event.currentTarget.ownerDocument.getElementById(`megamenu-label-${activeCategoryIndex}`)?.focus();
      setActiveCategory(null);
    }
  };

  return (
    <>
      <Link className={styles.header__logo} to={ROUTES.Main()} tabIndex={0} onClick={escapeByLogo}>
        <KoinLogo />
      </Link>
      <div
        className={styles.megamenu}
        onBlur={(event) => {
          if (!event.currentTarget.contains(event.relatedTarget)) {
            setActiveCategory(null);
          }
        }}
        onMouseLeave={(event) => {
          if (!event.currentTarget.contains(event.currentTarget.ownerDocument.activeElement)) {
            setActiveCategory(null);
          }
        }}
      >
        <ul className={styles['megamenu__trigger-list']}>
          {DESKTOP_NAVIGATION.map((category, index) => (
            <li key={category.title}>
              <button
                className={cn({
                  [styles.megamenu__trigger]: true,
                  [styles['megamenu__trigger--active']]: activeCategory === category,
                })}
                id={`megamenu-label-${index}`}
                tabIndex={0}
                type="button"
                onClick={() => setActiveCategory(category)}
                onFocus={() => setActiveCategory(category)}
                onMouseEnter={() => setActiveCategory(category)}
                onKeyDown={handleMenuKeyDown}
                aria-expanded={activeCategory === category}
                aria-controls="megamenu-panel"
              >
                {category.title}
              </button>
            </li>
          ))}
        </ul>
        <div
          id="megamenu-panel"
          className={styles.megamenu__panel}
          hidden={!activeCategory}
          aria-labelledby={activeCategory ? `megamenu-label-${activeCategoryIndex}` : undefined}
        >
          <ul className={styles.megamenu__content}>
            {activeCategory?.submenu.map((menu) => {
              const preferred = IS_STAGE && menu.stageLink ? menu.stageLink : menu.link;
              const href = preferred ?? ROUTES.Main();

              return (
                <li key={menu.title}>
                  {/^(?:[a-z][a-z\d+.-]*:|\/\/)/i.test(href) ? (
                    <a
                      className={styles.megamenu__link}
                      href={href}
                      target={menu.openInNewTab ? '_blank' : undefined}
                      rel={menu.openInNewTab ? 'noopener noreferrer' : undefined}
                      onClick={(e) => handleMenuClick(e, menu.title)}
                      onKeyDown={handleMenuKeyDown}
                    >
                      {menu.label}
                    </a>
                  ) : (
                    <Link
                      className={styles.megamenu__link}
                      to={href}
                      preload={false}
                      target={menu.openInNewTab ? '_blank' : undefined}
                      rel={menu.openInNewTab ? 'noopener noreferrer' : undefined}
                      onClick={(e) => handleMenuClick(e, menu.title)}
                      onKeyDown={handleMenuKeyDown}
                    >
                      {menu.label}
                    </Link>
                  )}
                </li>
              );
            })}
          </ul>
        </div>
      </div>
      <ul className={styles['header__auth-menu']}>
        {I18N_ENABLED && (
          <li>
            <LanguageDropdown />
          </li>
        )}
        {!isLoggedin ? (
          <>
            <li className={styles['header__auth-link']}>
              <Link
                to={ROUTES.AuthSignup({ currentStep: '약관동의' })}
                preload={false}
                onClick={() => {
                  sessionLogger.actionSessionEvent({
                    session_name: 'sign_up',
                    event_name: 'DA2',
                    event_label: 'account__header__sign_up__header_entry__click',
                    value: '회원가입 시작',
                  });
                }}
              >
                회원가입
              </Link>
            </li>
            <li className={styles['header__auth-link']}>
              <Link
                to={ROUTES.Auth()}
                preload={false}
                onClick={() => {
                  logger.actionEventClick({
                    event_name: 'DA2',
                    event_label: 'account__header__login__header_entry__click',
                    value: '로그인 시도',
                  });
                }}
              >
                로그인
              </Link>
            </li>
          </>
        ) : (
          <>
            <li className={styles['header__auth-link']}>
              <button
                type="button"
                className={styles['header__auth-button']}
                onClick={() => {
                  openModal();
                  escapeByheader('정보수정');
                }}
              >
                정보수정
              </button>
            </li>
            <li className={styles['header__auth-link']}>
              <button
                onClick={() => {
                  logout();
                  escapeByheader('로그아웃');
                  logger.actionEventClick({
                    event_name: 'DA2',
                    event_label: 'account__header__logout__click',
                    value: '로그아웃',
                  });
                }}
                type="button"
                className={styles['header__auth-button']}
              >
                로그아웃
              </button>
            </li>
          </>
        )}
      </ul>
    </>
  );
}
