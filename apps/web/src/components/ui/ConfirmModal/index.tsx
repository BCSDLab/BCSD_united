import { type HTMLAttributes, type ReactNode, useId, useRef } from 'react';
import { cn } from '@bcsdlab/utils';

import Portal from 'components/Portal';
import { useBodyScrollLock } from 'utils/hooks/ui/useBodyScrollLock';
import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';

import { useDialogFocus } from './useDialogFocus';
import styles from './ConfirmModal.module.scss';

// Figma KOIN Design System `Modal / Mobile`: 가운데 확인 대화상자. 오른쪽이 주 동작, 왼쪽이 보조 동작이다.
// components/modal/Modal과 이름이 겹치지 않도록 ConfirmModal로 둔다.
export interface ConfirmModalProps extends Omit<HTMLAttributes<HTMLDivElement>, 'title' | 'color'> {
  isOpen: boolean;
  onClose: () => void;
  title: ReactNode;
  description?: ReactNode;
  color?: 'default' | 'warning' | 'danger';
  primaryLabel: string;
  onPrimary: () => void;
  secondaryLabel?: string;
  // 생략하면 onClose를 부른다
  onSecondary?: () => void;
  closeOnBackdropClick?: boolean;
}

export default function ConfirmModal({
  isOpen,
  onClose,
  title,
  description,
  color = 'default',
  primaryLabel,
  onPrimary,
  secondaryLabel = '취소',
  onSecondary,
  closeOnBackdropClick = true,
  className,
  ...rest
}: ConfirmModalProps) {
  const titleId = useId();
  const descriptionId = useId();
  const secondaryRef = useRef<HTMLButtonElement>(null);

  useBodyScrollLock(isOpen);

  const { containerRef, backgroundRef } = useOutsideClick<HTMLDivElement>({
    onOutsideClick: () => {
      if (closeOnBackdropClick) onClose();
    },
  });

  useDialogFocus({ isOpen, onClose, containerRef, initialFocusRef: secondaryRef });

  if (!isOpen) return null;

  return (
    <Portal>
      <div ref={backgroundRef} className={styles.backdrop}>
        <div
          ref={containerRef}
          role="alertdialog"
          aria-modal="true"
          aria-labelledby={titleId}
          aria-describedby={description ? descriptionId : undefined}
          tabIndex={-1}
          className={cn({ [styles.modal]: true, [className ?? '']: !!className })}
          {...rest}
        >
          <div className={styles.modal__text}>
            <h2 id={titleId} className={styles.modal__title}>
              {title}
            </h2>
            {description && (
              <p id={descriptionId} className={styles.modal__description}>
                {description}
              </p>
            )}
          </div>
          <div className={styles.modal__actions}>
            <button
              ref={secondaryRef}
              type="button"
              className={cn({ [styles.modal__button]: true, [styles['modal__button--secondary']]: true })}
              onClick={onSecondary ?? onClose}
            >
              {secondaryLabel}
            </button>
            <button
              type="button"
              className={cn({ [styles.modal__button]: true, [styles[`modal__button--${color}`]]: true })}
              onClick={onPrimary}
            >
              {primaryLabel}
            </button>
          </div>
        </div>
      </div>
    </Portal>
  );
}
