import type { ButtonHTMLAttributes, ReactElement, ReactNode, SVGProps } from 'react';
import { cn } from '@bcsdlab/utils';

import ArrowIcon from 'assets/svg/common/chevron-right-icon.svg';

import styles from './Button.module.scss';
import variants from './ButtonVariants.module.css';

interface ButtonBaseProps extends ButtonHTMLAttributes<HTMLButtonElement> {
  startIcon?: ReactElement<SVGProps<SVGSVGElement>>;
  endIcon?: ReactElement<SVGProps<SVGSVGElement>>;
  children?: ReactNode;
  fullWidth?: boolean;
}

// 모바일 상점·주문 화면용 버튼 (KOIN_ORDER_WEBVIEW의 Button과 같은 모양). kind를 주지 않으면 이 모양이다.
interface OrderButtonProps extends ButtonBaseProps {
  kind?: undefined;
  color?: 'primary' | 'neutral' | 'gray' | 'white' | 'darkGray';
  size?: 'sm' | 'md' | 'lg';
  state?: 'default' | 'disabled';
}

// Figma `Button / Primary / Filled`, `Button / Primary / Outline`. 눌림(pressed)은 :active로 표시한다.
interface PrimaryButtonProps extends ButtonBaseProps {
  kind: 'primary-filled' | 'primary-outline';
  color?: never;
  size?: 'xs' | 's' | 'm' | 'l' | 'xl';
  state?: 'default' | 'disabled';
}

interface TextButtonProps extends ButtonBaseProps {
  kind: 'text-plain' | 'text-trailing-arrow';
  color?: never;
  size?: 'xs' | 's' | 'm' | 'l' | 'xl';
  state?: 'default' | 'disabled' | 'danger' | 'warning';
}

// Figma `Button / Text / Pill / Filled`, `Button / Text / Pill / Outline`
interface PillButtonProps extends ButtonBaseProps {
  kind: 'text-pill-filled' | 'text-pill-outline';
  color?: never;
  size?: 's' | 'm' | 'l';
  state?: 'default' | 'disabled';
}

interface IconButtonProps extends Omit<ButtonBaseProps, 'children' | 'endIcon'> {
  kind: 'icon-license' | 'icon-van-plain' | 'icon-van-outline';
  color?: never;
  size?: 's' | 'm' | 'l' | 'xl';
  state?: 'default' | 'disabled' | 'danger' | 'warning';
  'aria-label': string;
  startIcon: ReactElement<SVGProps<SVGSVGElement>>;
  children?: never;
  endIcon?: never;
}

interface WriteButtonProps extends ButtonBaseProps {
  kind: 'write';
  color?: never;
  size?: 's' | 'm' | 'l';
  state?: 'default' | 'disabled';
}

export type ButtonProps =
  | OrderButtonProps
  | PrimaryButtonProps
  | TextButtonProps
  | PillButtonProps
  | IconButtonProps
  | WriteButtonProps;

const SHAPE_BY_KIND = {
  'primary-filled': 'primary',
  'primary-outline': 'primary',
  'text-plain': 'text',
  'text-pill-filled': 'pill',
  'text-pill-outline': 'pill',
  'text-trailing-arrow': 'text',
  'icon-license': 'text',
  'icon-van-plain': 'text',
  'icon-van-outline': 'text',
  write: 'text',
} as const;

export default function Button({
  kind,
  color = 'primary',
  size,
  startIcon,
  endIcon,
  children,
  state = 'default',
  fullWidth = false,
  className,
  type = 'button',
  ...rest
}: ButtonProps) {
  const isDisabled = state === 'disabled';
  const variantClass = kind && variants[kind];
  let leading = startIcon;
  if (!leading && kind === 'write') {
    leading = (
      <svg
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.75"
        strokeLinecap="round"
        strokeLinejoin="round"
      >
        <path d="M12 20h8M15.5 4.5l4 4M5 15l9.75-9.75a2.83 2.83 0 0 1 4 4L9 19l-5 1z" />
      </svg>
    );
  }
  const trailing = endIcon ?? (kind === 'text-trailing-arrow' ? <ArrowIcon /> : undefined);
  const kindClass = kind && (variantClass ?? styles[`button--${kind}`]);
  const kindStateClass = kind === 'text-plain' && styles[`button--${kind}-${state}`];

  const classNames = kind
    ? cn({
        [styles.button]: true,
        [styles['button--ds']]: true,
        [kindClass || '']: !!kindClass,
        [styles[`button--${SHAPE_BY_KIND[kind]}-${size ?? 'm'}`]]: true,
        [kindStateClass || '']: !!kindStateClass,
        [styles['button--full-width']]: fullWidth,
        [className ?? '']: !!className,
      })
    : cn({
        [styles.button]: true,
        [styles[`button--${size ?? 'md'}`]]: true,
        [styles['button--full-width']]: fullWidth,
        [styles['button--disabled']]: isDisabled,
        [styles[`button--${color}`]]: !isDisabled,
        [className ?? '']: !!className,
      });

  return (
    <button
      type={type}
      disabled={isDisabled}
      className={classNames}
      data-state={variantClass ? state : undefined}
      data-size={variantClass ? (size ?? 'm') : undefined}
      {...rest}
    >
      {leading && (
        <span className={styles['button__start-icon']} aria-hidden="true">
          {leading}
        </span>
      )}
      {children ?? (kind === 'write' ? '글쓰기' : undefined)}
      {trailing && (
        <span className={styles['button__end-icon']} aria-hidden="true">
          {trailing}
        </span>
      )}
    </button>
  );
}
