import { cn } from '@bcsdlab/utils';

import {
  LAST_SHUTTLE_ROUTE,
  lastShuttleSelection,
  SHUTTLE_CATEGORIES,
} from 'components/Bus/BusCoursePage/recentTimetable';
import { isomorphicLocalStorage } from 'utils/ts/env';

import styles from './ShuttleCategoryTabs.module.scss';

interface ShuttleCategoryTabsProps {
  category: string;
  onChange: (v: string) => void;
}

export function ShuttleCategoryTabs({ category, onChange }: ShuttleCategoryTabsProps) {
  return (
    <div className={styles['course-category']}>
      {SHUTTLE_CATEGORIES.map((value) => (
        <button
          key={value}
          className={cn({
            [styles['course-category__button']]: true,
            [styles['course-category__button--selected']]: value === category,
          })}
          type="button"
          aria-pressed={value === category}
          onClick={() => {
            isomorphicLocalStorage.setJSONItem(LAST_SHUTTLE_ROUTE, { ...lastShuttleSelection(), category: value });
            onChange(value);
          }}
        >
          {value}
        </button>
      ))}
    </div>
  );
}
