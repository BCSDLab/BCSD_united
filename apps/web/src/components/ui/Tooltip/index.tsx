import {
  cloneElement,
  type FocusEvent,
  type HTMLAttributes,
  isValidElement,
  type ReactElement,
  type ReactNode,
  useEffect,
  useId,
  useState,
} from 'react';
import { cn } from '@bcsdlab/utils';

import CloseIcon from 'assets/svg/feedback/close-icon.svg';

import styles from './Tooltip.module.scss';

// 꼬리가 말풍선의 어느 쪽에 붙는지 나타낸다. 'top'이면 꼬리가 위에 있고 말풍선은 트리거 아래에 뜬다.
export type TooltipArrow =
  | 'top-left'
  | 'top'
  | 'top-right'
  | 'bottom-left'
  | 'bottom'
  | 'bottom-right'
  | 'left'
  | 'right';

// Figma 이름을 따른다: light는 어두운(N600) 말풍선에 흰 글자, dark는 흰 말풍선에 N600 글자와 그림자다.
export type TooltipMode = 'light' | 'dark';

type TriggerElement = ReactElement<{ 'aria-describedby'?: string }>;

// Figma KOIN Design System `Tooltip`: 트리거(children)에 붙어 뜨는 한 줄 말풍선.
// open을 넘기면 제어 모드, 아니면 트리거에 마우스를 올리거나 초점이 가면 뜬다. Escape로 닫는다.
export interface TooltipProps extends Omit<
  HTMLAttributes<HTMLSpanElement>,
  'content' | 'onMouseEnter' | 'onMouseLeave' | 'onFocus' | 'onBlur'
> {
  content: ReactNode;
  children: TriggerElement;
  arrow?: TooltipArrow;
  mode?: TooltipMode;
  // 글자 오른쪽 20×20 칸. onClose가 있으면 닫기 버튼 안에 그리고, 생략하면 닫기 아이콘을 쓴다.
  icon?: ReactNode;
  onClose?: () => void;
  closeLabel?: string;
  open?: boolean;
  defaultOpen?: boolean;
  onOpenChange?: (open: boolean) => void;
  bubbleClassName?: string;
}

export default function Tooltip({
  content,
  children,
  arrow = 'bottom',
  mode = 'light',
  icon,
  onClose,
  closeLabel = '닫기',
  open,
  defaultOpen = false,
  onOpenChange,
  className,
  bubbleClassName,
  ...rest
}: TooltipProps) {
  const tooltipId = useId();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(defaultOpen);
  const isOpen = open ?? uncontrolledOpen;

  const setOpen = (next: boolean) => {
    if (open === undefined) setUncontrolledOpen(next);
    onOpenChange?.(next);
  };

  useEffect(() => {
    if (!isOpen) return undefined;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      if (open === undefined) setUncontrolledOpen(false);
      onOpenChange?.(false);
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => document.removeEventListener('keydown', handleKeyDown);
  }, [isOpen, open, onOpenChange]);

  const handleBlur = (e: FocusEvent<HTMLSpanElement>) => {
    if (!e.currentTarget.contains(e.relatedTarget)) setOpen(false);
  };

  const trigger =
    isOpen && isValidElement(children)
      ? cloneElement(children, {
          'aria-describedby': [children.props['aria-describedby'], tooltipId].filter(Boolean).join(' '),
        })
      : children;

  return (
    <span
      className={cn({ [styles.tooltip]: true, [className ?? '']: !!className })}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onFocus={() => setOpen(true)}
      onBlur={handleBlur}
      {...rest}
    >
      {trigger}
      {isOpen && (
        <span
          id={tooltipId}
          role={onClose ? undefined : 'tooltip'}
          className={cn({
            [styles.tooltip__bubble]: true,
            [styles[`tooltip__bubble--${arrow}`]]: true,
            [styles[`tooltip__bubble--${mode}`]]: true,
            [bubbleClassName ?? '']: !!bubbleClassName,
          })}
        >
          <span className={styles.tooltip__label}>{content}</span>
          {onClose ? (
            <button type="button" className={styles.tooltip__icon} aria-label={closeLabel} onClick={onClose}>
              {icon ?? <CloseIcon aria-hidden />}
            </button>
          ) : (
            icon && (
              <span className={styles.tooltip__icon} aria-hidden>
                {icon}
              </span>
            )
          )}
        </span>
      )}
    </span>
  );
}
