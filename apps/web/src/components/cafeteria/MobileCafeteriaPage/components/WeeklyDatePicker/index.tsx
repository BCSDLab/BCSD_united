import { cn } from '@bcsdlab/utils';

import { useCafeteriaLiveNow } from 'components/cafeteria/hooks/useCafeteriaLiveNow';
import { useCafeteriaParams } from 'components/cafeteria/hooks/useCafeteriaParams';
import { DINING_WEEKDAY_SHORT_KEYS } from 'components/cafeteria/utils/messages';
import { useLanguage } from 'utils/language/useLanguage';
import useUiText from 'utils/language/useUiText';
import { kstDateKey, kstDayOfWeek } from 'utils/ts/calendar';

import styles from './WeeklyDatePicker.module.css';

export default function WeeklyDatePicker() {
  const t = useUiText();
  const { language } = useLanguage();
  const { date } = useCafeteriaParams();
  const dateFormatter = new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Seoul',
  });
  const today = useCafeteriaLiveNow();

  const thisWeek = Array.from({ length: 7 }, (_, index) => new Date(today.getTime() + (index - 3) * 86400000));
  const dateFormat = (d = today) => kstDateKey(d);

  return (
    <div className={styles.container}>
      <div className={styles.picker}>
        <div className={styles.picker__container}>
          {thisWeek.map((day) => (
            <div
              className={cn({
                [styles.picker__date]: true,
                [styles['picker__date--before']]: dateFormat(day) < dateFormat(),
              })}
              key={dateFormat(day)}
            >
              {t(DINING_WEEKDAY_SHORT_KEYS[kstDayOfWeek(day)])}
              <button
                className={cn({
                  [styles.picker__button]: true,
                  [styles['picker__button--before']]: dateFormat(day) < dateFormat(),
                  [styles['picker__button--selected']]: dateFormat(day) === dateFormat(date.current()),
                  [styles['picker__button--today']]: dateFormat(day) === dateFormat(),
                })}
                type="button"
                aria-label={t('dining__main__calendar_date__a11y', {
                  date: dateFormatter.format(day),
                  weekday: t(DINING_WEEKDAY_SHORT_KEYS[kstDayOfWeek(day)]),
                })}
                aria-pressed={dateFormat(day) === dateFormat(date.current())}
                aria-current={dateFormat(day) === dateFormat() ? 'date' : undefined}
                onClick={() => date.set(day)}
              >
                {dateFormat(day) === dateFormat() && <div className={styles['picker__button--selector']} />}
                {Number(dateFormat(day).slice(-2))}
              </button>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
