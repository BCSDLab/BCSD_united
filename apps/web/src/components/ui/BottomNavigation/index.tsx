import type { MouseEventHandler } from 'react';

import CategoryIcon from 'assets/svg/common/category-icon.svg';
import ClipboardIcon from 'assets/svg/common/clipboard-icon.svg';
import HomeIcon from 'assets/svg/common/home-icon.svg';
import UserIcon from 'assets/svg/common/user-icon.svg';

import styles from './BottomNavigation.module.css';

const ITEMS = [
  { tab: 'home', label: '홈', Icon: HomeIcon },
  { tab: 'category', label: '카테고리', Icon: CategoryIcon },
  { tab: 'board', label: '게시판', Icon: ClipboardIcon },
  { tab: 'profile', label: '프로필', Icon: UserIcon },
] as const;

export type BottomNavigationTab = (typeof ITEMS)[number]['tab'];

export interface BottomNavigationRoute {
  href: string;
  label?: string;
  onClick?: MouseEventHandler<HTMLAnchorElement>;
}

export interface BottomNavigationProps {
  routes: Record<BottomNavigationTab, BottomNavigationRoute>;
  activeTab?: BottomNavigationTab;
  label?: string;
  className?: string;
}

export default function BottomNavigation({ routes, activeTab, label = '하단 메뉴', className }: BottomNavigationProps) {
  return (
    <nav
      className={className ? `${styles['bottom-navigation']} ${className}` : styles['bottom-navigation']}
      aria-label={label}
    >
      <ul className={styles['bottom-navigation__list']}>
        {ITEMS.map(({ tab, label: defaultLabel, Icon }) => {
          const route = routes[tab];

          return (
            <li className={styles['bottom-navigation__item']} key={tab}>
              <a
                className={styles['bottom-navigation__link']}
                href={route.href}
                onClick={route.onClick}
                aria-current={activeTab === tab ? 'page' : undefined}
              >
                <Icon className={styles['bottom-navigation__icon']} aria-hidden="true" />
                <span>{route.label ?? defaultLabel}</span>
              </a>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
