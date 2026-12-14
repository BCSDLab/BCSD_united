import type { MouseEventHandler, ReactNode } from 'react';

import ArrowBackIcon from 'assets/svg/black-arrow-back-icon.svg';

import styles from './NavigationBar.module.css';

type NavigationBarTarget =
  | { href: string; onClick?: MouseEventHandler<HTMLAnchorElement>; disabled?: never }
  | { href?: never; onClick: MouseEventHandler<HTMLButtonElement>; disabled?: boolean };

export type NavigationBarBack = NavigationBarTarget & { label?: string };
export type NavigationBarAction = NavigationBarTarget & { label: string; icon?: ReactNode };

export type NavigationBarProps = {
  title: ReactNode;
  platform?: 'galaxy' | 'ios';
  headingLevel?: 1 | 2 | 3 | 4 | 5 | 6;
  className?: string;
} & (
  | { variant: 'main'; back?: never; action?: NavigationBarAction }
  | { variant: 'back'; back: NavigationBarBack; action?: never }
  | { variant: 'back-action'; back: NavigationBarBack; action: NavigationBarAction }
);

function NavigationControl({
  control,
  label,
  icon,
}: {
  control: NavigationBarTarget;
  label: string;
  icon?: ReactNode;
}) {
  const className = styles['navigation-bar__control'];
  const ariaLabel = icon == null ? undefined : label;
  const content =
    icon == null ? (
      label
    ) : (
      <span className={styles['navigation-bar__icon']} aria-hidden="true">
        {icon}
      </span>
    );

  if (control.href !== undefined) {
    return (
      <a className={className} href={control.href} onClick={control.onClick} aria-label={ariaLabel}>
        {content}
      </a>
    );
  }

  return (
    <button
      className={className}
      type="button"
      onClick={control.onClick}
      disabled={control.disabled}
      aria-label={ariaLabel}
    >
      {content}
    </button>
  );
}

export default function NavigationBar({
  variant,
  title,
  back,
  action,
  platform = 'ios',
  headingLevel = 1,
  className,
}: NavigationBarProps) {
  const Heading = `h${headingLevel}` as const;

  return (
    <header
      className={className ? `${styles['navigation-bar']} ${className}` : styles['navigation-bar']}
      data-variant={variant}
      data-platform={platform}
    >
      {back && (
        <div className={styles['navigation-bar__back']}>
          <NavigationControl control={back} label={back.label ?? '뒤로 가기'} icon={<ArrowBackIcon />} />
        </div>
      )}
      <Heading className={styles['navigation-bar__title']}>{title}</Heading>
      {action && (
        <div className={styles['navigation-bar__action']}>
          <NavigationControl control={action} label={action.label} icon={action.icon} />
        </div>
      )}
    </header>
  );
}
