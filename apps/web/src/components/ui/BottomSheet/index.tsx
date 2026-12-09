import { type HTMLAttributes, type ReactNode, useId, useRef } from 'react';
import { cn } from '@bcsdlab/utils';

import CloseIcon from 'assets/svg/feedback/close-icon.svg';
import BottomModal from 'components/ui/BottomModal';
import { useDialogFocus } from 'components/ui/ConfirmModal/useDialogFocus';

import styles from './BottomSheet.module.scss';

export type BottomSheetButtons = 'one' | 'two-v1' | 'two-v2';

// Figma KOIN Design System `Bottom Sheet / Mobile`: 제목·닫기 머리, 내용 칸, 선택 설명, 버튼 영역.
// 'one'은 주 버튼 하나, 'two-v1'은 보조·주 버튼 가로 배치, 'two-v2'는 주·보조 버튼 세로 배치다.
export interface BottomSheetProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title'> {
  isOpen: boolean;
  onClose: () => void;
  title: ReactNode;
  children?: ReactNode;
  description?: ReactNode;
  buttons?: BottomSheetButtons;
  primaryLabel: string;
  onPrimary: () => void;
  primaryDisabled?: boolean;
  secondaryLabel?: string;
  // 생략하면 onClose를 부른다
  onSecondary?: () => void;
  closeLabel?: string;
}

export default function BottomSheet({
  isOpen,
  onClose,
  title,
  children,
  description,
  buttons = 'one',
  primaryLabel,
  onPrimary,
  primaryDisabled = false,
  secondaryLabel = '취소',
  onSecondary,
  closeLabel = '닫기',
  className,
  ...rest
}: BottomSheetProps) {
  const titleId = useId();
  const descriptionId = useId();
  const sheetRef = useRef<HTMLDivElement>(null);

  useDialogFocus({ isOpen, onClose, containerRef: sheetRef });

  const hasDescription = description !== undefined && description !== null;
  const primaryButton = (
    <button
      type="button"
      disabled={primaryDisabled}
      className={cn({ [styles.sheet__button]: true, [styles['sheet__button--primary']]: true })}
      onClick={onPrimary}
    >
      {primaryLabel}
    </button>
  );
  const secondaryButton =
    buttons === 'one' ? null : (
      <button
        type="button"
        className={cn({ [styles.sheet__button]: true, [styles['sheet__button--secondary']]: true })}
        onClick={onSecondary ?? onClose}
      >
        {secondaryLabel}
      </button>
    );

  return (
    <BottomModal
      isOpen={isOpen}
      onClose={onClose}
      aria-label={undefined}
      aria-labelledby={titleId}
      aria-describedby={hasDescription ? descriptionId : undefined}
      className={cn({ [styles.sheet]: true, [className ?? '']: !!className })}
      {...rest}
    >
      <div
        ref={sheetRef}
        tabIndex={-1}
        className={cn({
          [styles.sheet__body]: true,
          [styles[`sheet__body--${buttons}`]]: true,
          [styles['sheet__body--with-description']]: hasDescription,
        })}
      >
        <div className={styles.sheet__header}>
          <h2
            id={titleId}
            className={cn({
              [styles.sheet__title]: true,
              // Figma two-v2는 설명이 없을 때만 제목을 Regular로 쓴다
              [styles['sheet__title--regular']]: buttons === 'two-v2' && !hasDescription,
            })}
          >
            {title}
          </h2>
          <button type="button" className={styles.sheet__close} aria-label={closeLabel} onClick={onClose}>
            <CloseIcon aria-hidden />
          </button>
        </div>
        <div className={styles.sheet__content}>{children}</div>
        {hasDescription && (
          <p id={descriptionId} className={styles.sheet__description}>
            {description}
          </p>
        )}
        <div className={styles.sheet__actions}>
          {buttons === 'two-v2' ? (
            <>
              {primaryButton}
              {secondaryButton}
            </>
          ) : (
            <>
              {secondaryButton}
              {primaryButton}
            </>
          )}
        </div>
      </div>
    </BottomModal>
  );
}
