import type { HTMLAttributes, ReactElement, SVGProps } from 'react';
import { cn } from '@bcsdlab/utils';

import styles from './Badge.module.scss';

interface BadgeBaseProps extends HTMLAttributes<HTMLDivElement> {
  label?: string;
  startIcon?: ReactElement<SVGProps<SVGSVGElement>>;
  endIcon?: ReactElement<SVGProps<SVGSVGElement>>;
}

// 모바일 상점·주문 화면용 알약 모양 라벨 (KOIN_ORDER_WEBVIEW의 Badge와 같은 모양)
interface OrderBadgeProps extends BadgeBaseProps {
  variant?: 'default' | 'outlined';
  color?: 'primary' | 'primaryLight' | 'neutral' | 'white';
  size?: 'xs' | 'sm' | 'md' | 'lg';
  font?: 'sm' | 'xs';
}

const MOBILE_COLORS = [
  'default',
  'danger',
  'warning',
  'disabled',
  'weak-study',
  'weak-other',
  'weak-project',
  'weak-external',
  'weak-contest',
] as const;

type MobileBadgeColor = (typeof MOBILE_COLORS)[number];

// Figma `Badge / Mobile`. color가 이 목록의 값이면 이 모양이다(Figma의 −0.31° 기울기는 넣지 않았다).
interface MobileBadgeProps extends BadgeBaseProps {
  color: MobileBadgeColor;
  size?: 'large' | 'medium' | 'small';
  variant?: never;
  font?: never;
}

export type BadgeProps = OrderBadgeProps | MobileBadgeProps;

function isMobileColor(color: BadgeProps['color']): color is MobileBadgeColor {
  return (MOBILE_COLORS as readonly string[]).includes(color ?? '');
}

export default function Badge({
  variant = 'default',
  color = 'primary',
  size,
  font = 'sm',
  label,
  startIcon,
  endIcon,
  className,
  ...rest
}: BadgeProps) {
  const classNames = isMobileColor(color)
    ? cn({
        [styles.badge]: true,
        [styles['badge--mobile']]: true,
        [styles[`badge--${size ?? 'medium'}`]]: true,
        [styles[`badge--${color}`]]: true,
        [className ?? '']: !!className,
      })
    : cn({
        [styles.badge]: true,
        [styles[`badge--${size ?? 'lg'}`]]: true,
        [styles[`badge--font-${font}`]]: true,
        [styles[`badge--${color}-${variant}`]]: true,
        [className ?? '']: !!className,
      });

  return (
    <div className={classNames} {...rest}>
      {startIcon && <span className={styles['badge__start-icon']}>{startIcon}</span>}
      {label && <span>{label}</span>}
      {endIcon && <span className={styles['badge__end-icon']}>{endIcon}</span>}
    </div>
  );
}
