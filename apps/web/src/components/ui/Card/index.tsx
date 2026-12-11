import type { ComponentPropsWithoutRef, ReactNode } from 'react';
import { cn } from '@bcsdlab/utils';

import styles from './Card.module.css';

interface CardContentProps {
  title: ReactNode;
  href?: string;
  headingLevel?: 2 | 3 | 4 | 5 | 6;
  media?: ReactNode;
  badge?: ReactNode;
  description?: ReactNode;
  metadata?: ReactNode;
  actions?: ReactNode;
  children?: ReactNode;
}

export interface CardProps extends Omit<ComponentPropsWithoutRef<'article'>, 'title'>, CardContentProps {
  variant?: 'shortcut' | 'transport' | 'store-basic' | 'meal' | 'vanpool' | 'recruitment' | 'applicant' | 'home-store';
}

export interface ListRowProps extends Omit<ComponentPropsWithoutRef<'li'>, 'title'>, CardContentProps {
  variant?: 'notice' | 'lost-item';
}

const cardLayouts = {
  shortcut: styles.shortcut,
  transport: styles.compact,
  'store-basic': styles.side,
  meal: styles.meal,
  vanpool: styles.compact,
  recruitment: styles.stacked,
  applicant: styles.side,
  'home-store': styles.stacked,
};

function CardContent({
  title,
  href,
  headingLevel = 3,
  media,
  badge,
  description,
  metadata,
  actions,
  children,
  mediaAfterDetails = false,
}: CardContentProps & { mediaAfterDetails?: boolean }) {
  const Heading = `h${headingLevel}` as const;
  const illustration = media == null ? null : <div className={styles.media}>{media}</div>;

  return (
    <>
      {!mediaAfterDetails && illustration}
      <div className={styles.content}>
        <header className={styles.header}>
          {badge != null && <div className={styles.badge}>{badge}</div>}
          <Heading className={styles.title}>{href === undefined ? title : <a href={href}>{title}</a>}</Heading>
        </header>
        {description != null && <div className={styles.description}>{description}</div>}
        {children}
        {metadata != null && <div className={styles.metadata}>{metadata}</div>}
        {mediaAfterDetails && illustration}
        {actions != null && <div className={styles.actions}>{actions}</div>}
      </div>
    </>
  );
}

export default function Card({
  variant = 'store-basic',
  className,
  title,
  href,
  headingLevel,
  media,
  badge,
  description,
  metadata,
  actions,
  children,
  ...rest
}: CardProps) {
  return (
    <article
      {...rest}
      className={cn({ [styles.card]: true, [cardLayouts[variant]]: true, [className ?? '']: !!className })}
    >
      <CardContent
        {...{ title, href, headingLevel, media, badge, description, metadata, actions }}
        mediaAfterDetails={variant === 'meal'}
      >
        {children}
      </CardContent>
    </article>
  );
}

export function ListRow({
  variant = 'notice',
  className,
  title,
  href,
  headingLevel,
  media,
  badge,
  description,
  metadata,
  actions,
  children,
  ...rest
}: ListRowProps) {
  return (
    <li
      {...rest}
      className={cn({ [styles.row]: true, [styles.side]: variant === 'lost-item', [className ?? '']: !!className })}
    >
      <CardContent {...{ title, href, headingLevel, media, badge, description, metadata, actions }}>
        {children}
      </CardContent>
    </li>
  );
}

export interface CardShareActionProps extends Omit<
  ComponentPropsWithoutRef<'button'>,
  'children' | 'type' | 'onClick'
> {
  label?: string;
  onShare: NonNullable<ComponentPropsWithoutRef<'button'>['onClick']>;
}

export function CardShareAction({ label = '공유', onShare, className, ...rest }: CardShareActionProps) {
  return (
    <button
      {...rest}
      className={cn({ [styles.share]: true, [className ?? '']: !!className })}
      type="button"
      onClick={onShare}
    >
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
        focusable="false"
      >
        <path d="M12 15V3m-4 4 4-4 4 4M7 10H5v11h14V10h-2" />
      </svg>
      {label}
    </button>
  );
}
