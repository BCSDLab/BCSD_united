import { useEffect, useRef, useState } from 'react';
import type { KeyboardEvent } from 'react';

import { DAYS } from 'static/day';
import {
  formatKoreanDate,
  getCalendarDates,
  getDaysInMonth,
  isSameDate,
  toKoreanCalendarDate,
} from 'utils/ts/calendar';

import styles from './DatePicker.module.css';

interface CalendarPanelProps {
  selectedDate: Date | null;
  onSelect: (date: Date) => void;
}

export default function CalendarPanel({ selectedDate, onSelect }: CalendarPanelProps) {
  const [today] = useState(() => toKoreanCalendarDate(new Date()));
  const [activeDate, setActiveDate] = useState(() => selectedDate ?? today);
  const activeButton = useRef<HTMLButtonElement>(null);
  const shouldFocusDay = useRef(true);
  const year = activeDate.getFullYear();
  const month = activeDate.getMonth();
  const monthName = `${year}년 ${month + 1}월`;
  const dates = getCalendarDates(year, month);

  useEffect(() => {
    if (shouldFocusDay.current) activeButton.current?.focus({ preventScroll: true });
    shouldFocusDay.current = false;
  }, [activeDate]);

  const moveMonth = (offset: number) => {
    const target = new Date(year, month + offset, 1);
    target.setDate(Math.min(activeDate.getDate(), getDaysInMonth(target.getFullYear(), target.getMonth())));
    setActiveDate(target);
  };

  const handleDayKey = (event: KeyboardEvent<HTMLButtonElement>, date: Date) => {
    let offset: number;
    switch (event.key) {
      case 'ArrowLeft':
        offset = -1;
        break;
      case 'ArrowRight':
        offset = 1;
        break;
      case 'ArrowUp':
        offset = -7;
        break;
      case 'ArrowDown':
        offset = 7;
        break;
      case 'Home':
        offset = -date.getDay();
        break;
      case 'End':
        offset = 6 - date.getDay();
        break;
      case 'PageUp':
      case 'PageDown':
        event.preventDefault();
        shouldFocusDay.current = true;
        moveMonth(event.key === 'PageUp' ? -1 : 1);

        return;
      default:
        return;
    }
    event.preventDefault();
    if (offset === 0) return;
    shouldFocusDay.current = true;
    setActiveDate(new Date(date.getFullYear(), date.getMonth(), date.getDate() + offset));
  };

  return (
    <div className={styles.calendar}>
      <div className={styles.calendar__header}>
        <button type="button" className={styles.calendar__arrow} aria-label="이전 달" onClick={() => moveMonth(-1)}>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m15 6-6 6 6 6" />
          </svg>
        </button>
        <p aria-live="polite" className={styles.calendar__month}>
          {monthName}
        </p>
        <button type="button" className={styles.calendar__arrow} aria-label="다음 달" onClick={() => moveMonth(1)}>
          <svg
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            strokeWidth="1.8"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m9 6 6 6-6 6" />
          </svg>
        </button>
      </div>
      <table aria-label={`${monthName} 달력`} className={styles.calendar__table}>
        <thead>
          <tr>
            {DAYS.map((day) => (
              <th key={day} scope="col">
                {day}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {Array.from({ length: dates.length / 7 }, (_, week) => (
            <tr key={dates[week * 7].date.getTime()}>
              {dates.slice(week * 7, (week + 1) * 7).map(({ date, currentMonth }) => {
                const active = isSameDate(date, activeDate);

                return (
                  <td key={date.getTime()}>
                    {currentMonth ? (
                      <button
                        ref={active ? activeButton : undefined}
                        className={styles.calendar__day}
                        type="button"
                        tabIndex={active ? 0 : -1}
                        aria-label={formatKoreanDate(date)}
                        aria-current={isSameDate(date, today) ? 'date' : undefined}
                        aria-pressed={selectedDate !== null && isSameDate(date, selectedDate)}
                        onClick={() => onSelect(date)}
                        onKeyDown={(event) => handleDayKey(event, date)}
                      >
                        {date.getDate()}
                      </button>
                    ) : (
                      <span aria-hidden="true" className={styles['calendar__other-day']}>
                        {date.getDate()}
                      </span>
                    )}
                  </td>
                );
              })}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
