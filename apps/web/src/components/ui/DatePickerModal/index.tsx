import { useId, useLayoutEffect, useRef } from 'react';

import CalendarPanel from 'components/ui/DatePicker/CalendarPanel';
import { useBodyScrollLock } from 'utils/hooks/ui/useBodyScrollLock';

import styles from 'components/ui/DatePicker/DatePicker.module.css';

interface DatePickerModalProps {
  selectedDate: Date | null;
  onChange: (date: Date) => void;
  onClose: () => void;
}

export default function DatePickerModal({ selectedDate, onChange, onClose }: DatePickerModalProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const backdropPressed = useRef(false);
  const titleId = useId();
  useBodyScrollLock();

  useLayoutEffect(() => {
    if (!dialog.current?.open) dialog.current?.showModal();
  }, []);

  return (
    <dialog
      ref={dialog}
      className={styles.modal}
      aria-labelledby={titleId}
      onClose={onClose}
      onPointerDown={(event) => {
        backdropPressed.current = event.target === event.currentTarget;
      }}
      onPointerUp={(event) => {
        if (backdropPressed.current && event.target === event.currentTarget) event.currentTarget.close();
        backdropPressed.current = false;
      }}
    >
      <div className={styles.modal__content}>
        <div className={styles.modal__header}>
          <h2 id={titleId}>날짜 선택</h2>
          <button
            type="button"
            className={styles.calendar__arrow}
            aria-label="달력 닫기"
            onClick={() => dialog.current?.close()}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.7"
              strokeLinecap="round"
              aria-hidden="true"
            >
              <path d="m6 6 12 12M18 6 6 18" />
            </svg>
          </button>
        </div>
        <CalendarPanel
          selectedDate={selectedDate}
          onSelect={(date) => {
            dialog.current?.close();
            onChange(date);
          }}
        />
      </div>
    </dialog>
  );
}
