import { useId, useMemo } from 'react';

import styles from './WeeklyCalendar.module.css';

export interface WeeklyCalendarDay {
  /** YYYY-MM-DD 달력 날짜 */
  date: string;
  disabled?: boolean;
}

export interface WeeklyCalendarProps {
  /** 표시 순서대로 정렬한 일주일 */
  days: readonly WeeklyCalendarDay[];
  /** 선택 값과 별개인 오늘의 YYYY-MM-DD 날짜 */
  today?: string;
  value?: string | null;
  defaultValue?: string;
  onValueChange?: (date: string) => void;
  label?: string;
  name?: string;
  locale?: string;
  className?: string;
}

export default function WeeklyCalendar({
  days,
  today,
  value,
  defaultValue,
  onValueChange,
  label = '주간 달력',
  name,
  locale = 'ko-KR',
  className,
}: WeeklyCalendarProps) {
  const generatedName = useId();
  const formatter = useMemo(
    () =>
      new Intl.DateTimeFormat(locale, {
        timeZone: 'UTC',
        weekday: 'short',
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }),
    [locale],
  );

  return (
    <fieldset className={className ? `${styles['weekly-calendar']} ${className}` : styles['weekly-calendar']}>
      <legend className={styles['weekly-calendar__legend']}>{label}</legend>
      <div className={styles['weekly-calendar__days']}>
        {days.map(({ date, disabled }) => {
          const parts = formatter.formatToParts(new Date(date));
          let weekday = '';
          let dayOfMonth = '';
          let dateLabel = '';
          for (const part of parts) {
            if (part.type === 'weekday') weekday = part.value;
            if (part.type === 'day') dayOfMonth = part.value;
            dateLabel += part.value;
          }

          return (
            <label className={styles['weekly-calendar__day']} key={date}>
              <input
                className={styles['weekly-calendar__input']}
                type="radio"
                name={name ?? generatedName}
                value={date}
                checked={value === undefined ? undefined : value === date}
                defaultChecked={value === undefined ? defaultValue === date : undefined}
                onChange={onValueChange ? () => onValueChange(date) : undefined}
                disabled={disabled}
                aria-current={date === today ? 'date' : undefined}
                aria-label={dateLabel}
              />
              <time className={styles['weekly-calendar__cell']} dateTime={date}>
                <span className={styles['weekly-calendar__weekday']}>{weekday}</span>
                <span className={styles['weekly-calendar__date']}>{dayOfMonth}</span>
              </time>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
