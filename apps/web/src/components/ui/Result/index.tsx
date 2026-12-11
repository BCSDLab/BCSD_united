import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@bcsdlab/utils';

import SleepIcon from 'assets/svg/common/sleep-bbico.svg';

import styles from './Result.module.scss';

// Figma KOIN Design System `Result`: 결과 없음·완료 같은 빈 화면 안내. 그림을 생략하면 잠자는 BCSD 심볼을 쓴다.
export interface ResultProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  title: ReactNode;
  description?: ReactNode;
  illustration?: ReactNode;
  actionLabel?: string;
  onAction?: () => void;
}

export default function Result({
  title,
  description,
  illustration,
  actionLabel,
  onAction,
  className,
  ...rest
}: ResultProps) {
  return (
    <div className={cn({ [styles.result]: true, [className ?? '']: !!className })} {...rest}>
      {illustration ?? <SleepIcon className={styles.result__illustration} aria-hidden />}
      <p className={styles.result__title}>{title}</p>
      {description !== undefined && description !== null && <p className={styles.result__description}>{description}</p>}
      {actionLabel !== undefined && (
        <button type="button" className={styles.result__action} onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
