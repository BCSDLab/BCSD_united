import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@bcsdlab/utils';

import { useTabs } from 'components/ui/headless/useTabs';

import styles from './Tabs.module.scss';

export interface TabItem {
  value: string;
  label: ReactNode;
  disabled?: boolean;
  // 탭과 연결된 패널(role="tabpanel")의 id. 지정하면 aria-controls로 연결한다.
  panelId?: string;
}

// Figma `Tab / Mobile`: 2~4개는 같은 너비로 나누고, 5개 이상은 좌우 24px 여백을 두고 가로로 스크롤한다.
interface TabsProps extends Omit<HTMLAttributes<HTMLDivElement>, 'onChange' | 'defaultValue' | 'role'> {
  items: readonly TabItem[];
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
}

const SCROLLABLE_ITEM_COUNT = 5;

export default function Tabs({ items, id, value, defaultValue, onChange, className, ...rest }: TabsProps) {
  const { selectedIndex, getTabProps } = useTabs({ items, id, value, defaultValue, onChange });
  const isScrollable = items.length >= SCROLLABLE_ITEM_COUNT;

  return (
    <div
      id={id}
      role="tablist"
      aria-orientation="horizontal"
      className={cn({
        [styles.tabs]: true,
        [styles['tabs--scrollable']]: isScrollable,
        [className ?? '']: !!className,
      })}
      {...rest}
    >
      {items.map((item, index) => {
        const isSelected = index === selectedIndex;

        return (
          <button
            key={item.value}
            {...getTabProps(index)}
            className={cn({
              [styles.tabs__tab]: true,
              [styles['tabs__tab--active']]: isSelected,
            })}
          >
            {item.label}
          </button>
        );
      })}
    </div>
  );
}
