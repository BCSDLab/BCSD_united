import { type RefObject, useEffect, useRef } from 'react';

const FOCUSABLE_SELECTOR = [
  'a[href]',
  'button:not([disabled])',
  'input:not([disabled])',
  'select:not([disabled])',
  'textarea:not([disabled])',
  '[tabindex]:not([tabindex="-1"])',
].join(',');

interface UseDialogFocusOptions {
  isOpen: boolean;
  onClose: () => void;
  containerRef: RefObject<HTMLElement | null>;
  initialFocusRef?: RefObject<HTMLElement | null>;
}

// 열린 대화상자 안으로 처음 초점을 옮기고, Tab 초점을 안에 가두고, Escape로 닫는다.
// 초점이 이 대화상자 안에 있을 때만 키를 처리하므로 위에 겹쳐 연 대화상자만 반응한다. 닫히면 연 요소로 초점을 되돌린다.
export function useDialogFocus({ isOpen, onClose, containerRef, initialFocusRef }: UseDialogFocusOptions) {
  const onCloseRef = useRef(onClose);

  useEffect(() => {
    onCloseRef.current = onClose;
  });

  useEffect(() => {
    const container = containerRef.current;
    if (!isOpen || !container) return undefined;

    const previouslyFocused = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    const getFocusable = () => Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE_SELECTOR));

    (initialFocusRef?.current ?? getFocusable()[0] ?? container).focus();

    const handleKeyDown = (e: KeyboardEvent) => {
      const active = document.activeElement;
      const isInside = container.contains(active);

      if (!isInside && active !== document.body) return;

      if (e.key === 'Escape') {
        e.preventDefault();
        onCloseRef.current();

        return;
      }

      if (e.key !== 'Tab') return;

      const focusable = getFocusable();
      const first = focusable[0];
      const last = focusable[focusable.length - 1];

      if (!first || !last) {
        e.preventDefault();
        container.focus();

        return;
      }

      if (e.shiftKey && (!isInside || active === first)) {
        e.preventDefault();
        last.focus();
      } else if (!e.shiftKey && (!isInside || active === last)) {
        e.preventDefault();
        first.focus();
      }
    };

    document.addEventListener('keydown', handleKeyDown);

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      previouslyFocused?.focus();
    };
  }, [isOpen, containerRef, initialFocusRef]);
}
