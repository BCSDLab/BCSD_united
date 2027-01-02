import { cn } from '@bcsdlab/utils';

import LeftArrow from 'assets/svg/left-angle-bracket.svg';
import RightArrow from 'assets/svg/right-angle-bracket.svg';
import CafeteriaInfoBoundary from 'components/cafeteria/components/CafeteriaInfoBoundary';
import { useCafeteriaParams } from 'components/cafeteria/hooks/useCafeteriaParams';
import { DINING_WEEKDAY_FULL_KEYS, DINING_WEEKDAY_SHORT_KEYS } from 'components/cafeteria/utils/messages';
import { useLanguage } from 'utils/language/useLanguage';
import useUiText from 'utils/language/useUiText';
import { kstDateKey, kstDayOfWeek } from 'utils/ts/calendar';

import CafeteriaInfoTrigger from './components/CafeteriaInfoTrigger';
import styles from './DateNavigator.module.css';

interface DayInfo {
  weekDay: number;
  dateOfMonth: number;
  date: Date;
}

const generateWeek = (today: Date) => {
  const currentDate = new Date(`${kstDateKey(today)}T00:00:00Z`);
  currentDate.setUTCDate(currentDate.getUTCDate() - kstDayOfWeek(currentDate));

  const week: DayInfo[] = [];
  for (let i = 0; i < 7; i += 1) {
    const weekDay = i;
    const dateOfMonth = currentDate.getUTCDate();
    const newDate = new Date(currentDate);
    week.push({
      weekDay,
      dateOfMonth,
      date: newDate,
    });
    currentDate.setUTCDate(currentDate.getUTCDate() + 1);
  }

  return week;
};

export default function DateNavigator() {
  const t = useUiText();
  const { language } = useLanguage();
  const { date } = useCafeteriaParams();
  const dateFormatter = new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: 'long',
    day: 'numeric',
    timeZone: 'Asia/Seoul',
  });

  const thisWeek = generateWeek(date.current());

  return (
    <div className={styles.container}>
      <div className={styles['date-wrapper']}>
        <div className={styles.date}>
          <button
            className={styles.date__button}
            type="button"
            aria-label={t('dining__main__previous_date__a11y')}
            onClick={date.setPrevWeek}
          >
            <LeftArrow />
          </button>
          <button
            className={cn({
              [styles.date__button]: true,
              [styles['date__button--today']]: date.checkToday(date.current()),
            })}
            type="button"
            aria-label={t('dining__main__today_date__a11y')}
            onClick={date.setToday}
          >
            {t('dining__main__go_to_today__button')}
          </button>
          <button
            className={styles.date__button}
            type="button"
            aria-label={t('dining__main__next_date__a11y')}
            onClick={date.setNextWeek}
          >
            <RightArrow />
          </button>
        </div>
        <CafeteriaInfoBoundary>
          <CafeteriaInfoTrigger />
        </CafeteriaInfoBoundary>
      </div>

      <div className={styles.week}>
        {thisWeek.map((dayInfo) => (
          <button
            key={dayInfo.weekDay}
            className={cn({
              [styles['week__one-day']]: true,
              [styles['week__one-day--selected']]: kstDateKey(dayInfo.date) === kstDateKey(date.current()),
            })}
            type="button"
            title={t('dining__main__calendar_date__a11y', {
              date: dateFormatter.format(dayInfo.date),
              weekday: t(DINING_WEEKDAY_SHORT_KEYS[dayInfo.weekDay]),
            })}
            onClick={() => date.set(dayInfo.date)}
          >
            <span
              className={cn({
                [styles.week__day]: true,
                [styles['week--today']]: date.checkToday(dayInfo.date),
                [styles['week--past']]: date.checkPast(dayInfo.date),
              })}
            >
              {t(DINING_WEEKDAY_FULL_KEYS[dayInfo.weekDay])}
            </span>
            <span
              className={cn({
                [styles.week__date]: true,
                [styles['week--today']]: date.checkToday(dayInfo.date),
                [styles['week--past']]: date.checkPast(dayInfo.date),
              })}
            >
              {dayInfo.dateOfMonth}
            </span>
            {date.checkToday(dayInfo.date) && <span className={styles['week__today-dot']} />}
          </button>
        ))}
      </div>
    </div>
  );
}
