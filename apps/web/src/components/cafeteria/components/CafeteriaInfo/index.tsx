import type { Opens, CoopShopDetailResponse } from 'api/coopshop/entity';
import CloseIcon from 'assets/svg/close-icon-grey.svg';
import { DINING_MEAL_KEYS } from 'components/cafeteria/utils/messages';
import PageHeader from 'components/ui/PageHeader';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import { useEscapeKeyDown } from 'utils/hooks/ui/useEscapeKeyDown';
import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';
import { useLanguage } from 'utils/language/useLanguage';
import useUiText from 'utils/language/useUiText';

import styles from './CafeteriaInfo.module.css';

const SCHEDULE_DINING_TYPES = {
  아침: 'BREAKFAST',
  점심: 'LUNCH',
  저녁: 'DINNER',
} as const;

interface ScheduleTableProps {
  title: string;
  schedules: Opens[];
}

function ScheduleTable({ title, schedules }: ScheduleTableProps) {
  const t = useUiText();

  return (
    <div className={styles.table}>
      <span className={styles.table__title}>{title}</span>
      <table className={styles.table__content}>
        <thead>
          <tr>
            <th>{t('dining__info__meal_time__label')}</th>
            <th>{t('dining__info__open_time__label')}</th>
            <th>{t('dining__info__close_time__label')}</th>
          </tr>
        </thead>
        <tbody>
          {schedules.map((schedule) => {
            const diningType = schedule.type && SCHEDULE_DINING_TYPES[schedule.type];

            return (
              <tr key={schedule.type}>
                <td>{diningType ? t(DINING_MEAL_KEYS[diningType]) : schedule.type}</td>
                <td>{schedule.open_time}</td>
                <td>{schedule.close_time}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

interface CafeteriaInfoProps {
  cafeteriaInfo: CoopShopDetailResponse;
  closeInfo: () => void;
}

export default function CafeteriaInfo({ cafeteriaInfo, closeInfo }: CafeteriaInfoProps) {
  const t = useUiText();
  const { language } = useLanguage();
  const weekday = cafeteriaInfo.opens.filter((schedule) => schedule.day_of_week === '평일');
  const saturday = cafeteriaInfo.opens.filter((schedule) => schedule.day_of_week === '토요일');
  const { backgroundRef } = useOutsideClick({ onOutsideClick: closeInfo });
  useEscapeKeyDown({ onEscape: closeInfo });
  const isMobile = useMediaQuery();
  const updatedDate = new Intl.DateTimeFormat(language, {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    timeZone: 'Asia/Seoul',
  }).format(new Date(`${cafeteriaInfo.updated_at}T00:00:00+09:00`));

  return (
    <div className={styles.background} ref={backgroundRef}>
      <div className={styles.box}>
        {isMobile && (
          <PageHeader
            title={t('dining__info__operating_info__title')}
            onBack={closeInfo}
            backButtonLabel={t('dining__info__close__a11y')}
          />
        )}
        <div className={styles.header}>
          <div className={styles.header__title}>
            <span className={styles.header__main}>
              {t('dining__info__semester_hours__title', {
                semester: cafeteriaInfo.semester ?? '',
                cafeteria_name: cafeteriaInfo.name,
              })}
            </span>
            <span className={styles.header__sub}>
              <span className={styles['header__sub--bold']}>{t('dining__info__cafeteria_location__label')}</span>
              {cafeteriaInfo.location}
            </span>
            <span className={styles.header__sub}>
              <span className={styles['header__sub--bold']}>{t('dining__info__cafeteria_phone__label')}</span>
              {cafeteriaInfo.phone}
            </span>
          </div>
          <button
            type="button"
            aria-label={t('dining__info__close__a11y')}
            className={styles['header__close-button']}
            onClick={closeInfo}
          >
            <CloseIcon />
          </button>
        </div>
        {isMobile && <div className={styles.division} />}

        <ScheduleTable title={t('dining__info__weekday_hours__title')} schedules={weekday} />
        <ScheduleTable
          title={t('dining__info__day_hours__title', { day: t('dining__main__weekday_sat_full__label') })}
          schedules={saturday}
        />

        <div className={styles.update}>{t('dining__info__updated_at__label', { date: updatedDate })}</div>
      </div>
    </div>
  );
}
