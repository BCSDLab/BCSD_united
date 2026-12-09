import { useId, useRef, useState } from 'react';
import type { ComponentProps, ReactNode } from 'react';
import { cn } from '@bcsdlab/utils';

import { formatKoreanDate } from 'utils/ts/calendar';

import CalendarPanel from './CalendarPanel';
import styles from './DatePicker.module.css';

interface DatePickerTriggerProps extends Omit<ComponentProps<'button'>, 'children' | 'type'> {
  date: Date | null;
  placeholder?: string;
}

export function DatePickerTrigger({
  date,
  placeholder = '날짜를 선택하세요',
  className,
  ...props
}: DatePickerTriggerProps) {
  return (
    <button
      {...props}
      type="button"
      aria-haspopup="dialog"
      data-empty={date === null ? '' : undefined}
      className={cn({ [styles.trigger]: true, [className ?? '']: !!className })}
    >
      <span className={styles.trigger__icon} aria-hidden="true">
        <svg
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          strokeWidth="1.7"
          strokeLinecap="round"
          strokeLinejoin="round"
        >
          <rect x="4" y="6" width="16" height="14" rx="3" />
          <path d="M8 4v4m8-4v4M4 11h16m-11 4h2m2 0h2" />
        </svg>
      </span>
      <span className={styles.trigger__value}>{date === null ? placeholder : formatKoreanDate(date)}</span>
      <svg
        className={styles.trigger__chevron}
        viewBox="0 0 24 24"
        fill="none"
        stroke="currentColor"
        strokeWidth="1.7"
        strokeLinecap="round"
        strokeLinejoin="round"
        aria-hidden="true"
      >
        <path d="m6 9 6 6 6-6" />
      </svg>
    </button>
  );
}

interface DatePickerProps {
  selectedDate: Date | null;
  onChange: (date: Date) => void;
  placeholder?: string;
  renderTrigger?: (toggle: () => void) => ReactNode;
}

export default function DatePicker({ selectedDate, onChange, placeholder, renderTrigger }: DatePickerProps) {
  const id = useId();
  const popover = useRef<HTMLDivElement>(null);
  const [open, setOpen] = useState(false);

  const toggle = () => {
    const panel = document.getElementById(id);
    if (!panel) return;
    const trigger = document.activeElement;
    const container = panel.parentElement;
    const source = trigger instanceof HTMLElement && container?.contains(trigger) ? trigger : container;
    panel.togglePopover({ source: source ?? undefined });
  };

  return (
    <div className={styles.picker}>
      {renderTrigger ? (
        renderTrigger(toggle)
      ) : (
        <DatePickerTrigger date={selectedDate} placeholder={placeholder} popoverTarget={id} aria-expanded={open} />
      )}
      <div
        ref={popover}
        id={id}
        popover="auto"
        role="dialog"
        aria-label="날짜 선택"
        className={styles.popover}
        onToggle={(event) => setOpen(event.newState === 'open')}
      >
        {open && (
          <CalendarPanel
            selectedDate={selectedDate}
            onSelect={(date) => {
              popover.current?.hidePopover();
              onChange(date);
            }}
          />
        )}
      </div>
    </div>
  );
}
