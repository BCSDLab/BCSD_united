import type { HTMLAttributes, ReactNode } from 'react';
import { cn } from '@bcsdlab/utils';

import AlertCircleIcon from 'assets/svg/feedback/alert-circle-icon.svg';
import CheckmarkCircleIcon from 'assets/svg/feedback/checkmark-circle-icon.svg';
import InfoCircleIcon from 'assets/svg/feedback/info-circle-icon.svg';

import styles from './Toast.module.scss';

export type ToastIcon = 'none' | 'info' | 'success' | 'error';

// Figma KOIN Design System `Toast`: 어두운 알림 막대. 띄우는 위치·시간은 호출하는 쪽이 정한다.
export interface ToastProps extends Omit<HTMLAttributes<HTMLDivElement>, 'children'> {
  message: ReactNode;
  icon?: ToastIcon;
  actionLabel?: string;
  onAction?: () => void;
}

const ICONS = {
  info: InfoCircleIcon,
  success: CheckmarkCircleIcon,
  error: AlertCircleIcon,
} as const;

export default function Toast({ message, icon = 'none', actionLabel, onAction, className, ...rest }: ToastProps) {
  const Icon = icon === 'none' ? null : ICONS[icon];
  const hasAction = actionLabel !== undefined;

  return (
    <div
      role={icon === 'error' ? 'alert' : 'status'}
      className={cn({
        [styles.toast]: true,
        [styles['toast--with-action']]: hasAction,
        [className ?? '']: !!className,
      })}
      {...rest}
    >
      <div className={styles.toast__content}>
        {Icon && (
          <span className={cn({ [styles.toast__icon]: true, [styles[`toast__icon--${icon}`]]: true })}>
            <Icon aria-hidden />
          </span>
        )}
        <p className={styles.toast__message}>{message}</p>
      </div>
      {hasAction && (
        <button type="button" className={styles.toast__action} onClick={onAction}>
          {actionLabel}
        </button>
      )}
    </div>
  );
}
