import type { ComponentPropsWithoutRef } from 'react';
import { cn } from '@bcsdlab/utils';

import Button from 'components/ui/Button';

import styles from './FloatingButton.module.css';

const labels = {
  write: '글쓰기',
  recruit: '모집하기',
  'scroll-top': '맨 위로',
};

export interface FloatingButtonProps extends Omit<ComponentPropsWithoutRef<'button'>, 'children' | 'type'> {
  variant: keyof typeof labels;
  iconOnly?: boolean;
  label?: string;
  onClick: NonNullable<ComponentPropsWithoutRef<'button'>['onClick']>;
}

export default function FloatingButton({
  variant,
  iconOnly = variant === 'scroll-top',
  label = labels[variant],
  className,
  // eslint-disable-next-line @typescript-eslint/no-unused-vars -- 색상은 변형이 결정하며 버튼에 전달하지 않는다.
  color,
  ...rest
}: FloatingButtonProps) {
  const scrollTop = variant === 'scroll-top';

  if (!scrollTop) {
    return (
      <Button
        aria-label={iconOnly ? label : undefined}
        {...rest}
        kind="write"
        className={cn({ [styles['write-icon-only']]: iconOnly, [className ?? '']: !!className })}
      >
        {!iconOnly && label}
      </Button>
    );
  }

  return (
    <button
      aria-label={iconOnly ? label : undefined}
      {...rest}
      type="button"
      className={cn({
        [styles.button]: true,
        [styles['button--icon-only']]: iconOnly,
        [className ?? '']: !!className,
      })}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="m6 15 6-6 6 6" />
      </svg>
      {!iconOnly && label}
    </button>
  );
}
