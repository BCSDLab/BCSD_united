import { cn } from '@bcsdlab/utils';
import { useRouter } from '@tanstack/react-router';

import type { DiningType } from 'api/dinings/entity';
import ArrowBackNewIcon from 'assets/svg/arrow-back-new.svg';
import StoreCtaIcon from 'assets/svg/Store/store-cta-icon.svg';
import { useCafeteriaLiveNow } from 'components/cafeteria/hooks/useCafeteriaLiveNow';
import { useCafeteriaParams } from 'components/cafeteria/hooks/useCafeteriaParams';
import { DINING_MEAL_KEYS, DINING_WEEKDAY_FULL_KEYS } from 'components/cafeteria/utils/messages';
import Suspense from 'components/ssr/SSRSuspense';
import { DINING_TYPES, DINING_TYPE_MAP } from 'static/cafeteria';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import { useSessionLogger } from 'utils/hooks/analytics/useSessionLogger';
import useScrollToTop from 'utils/hooks/ui/useScrollToTop';
import useUiText from 'utils/language/useUiText';
import { kstDateKey, kstDayOfWeek } from 'utils/ts/calendar';

import DateNavigator from './components/DateNavigator';
import PCDiningBlocks from './components/PCDiningBlocks';
import styles from './PCCafeteriaPage.module.css';

const getWeekAgo = (now: Date) => {
  const twoWeeksAgoSunday = new Date(`${kstDateKey(now)}T00:00:00Z`);
  twoWeeksAgoSunday.setUTCDate(twoWeeksAgoSunday.getUTCDate() - kstDayOfWeek(twoWeeksAgoSunday) - 8);

  return twoWeeksAgoSunday;
};

function PCCafeteriaComponent() {
  const t = useUiText();
  const { date, diningType, setDiningType } = useCafeteriaParams();
  const today = useCafeteriaLiveNow();
  const logger = useLogger();
  const router = useRouter();
  const sessionLogger = useSessionLogger();

  const handleDiningTypeChange = (value: DiningType) => {
    logger.actionEventClick({
      event_name: 'DA1',
      event_label: 'cafeteria__cafeteria__meal_time__select',
      value: DINING_TYPE_MAP[value],
      event_category: 'select',
    });
    setDiningType(value);
  };

  const handleDiningToStore = () => {
    sessionLogger.actionSessionEvent({
      event_label: 'dining_to_shop',
      value: DINING_TYPE_MAP[diningType],
      session_name: 'dining2shop',
      session_lifetime_minutes: 30,
    });
    router.navigate({ href: ROUTES.Store() });
  };

  const 지난주일요일 = getWeekAgo(today);
  const isThisWeek = 지난주일요일 < date.current();

  const formatDiningDate = () => {
    if (date.checkToday(date.current())) {
      return t('dining__shared__today_menu__title');
    }

    if (date.checkTomorrow(date.current())) {
      return t('dining__main__tomorrow_menu__title');
    }

    return t('dining__main__weekday_menu__title', {
      weekday: t(DINING_WEEKDAY_FULL_KEYS[kstDayOfWeek(date.current())]),
    });
  };

  useScrollToTop();

  return (
    <div className={styles.container}>
      <div className={styles['type-selector']}>
        <h1>{formatDiningDate()}</h1>
        <div className={styles['meal-tabs']} role="group" aria-label={t('dining__main__meal_selection__a11y')}>
          {DINING_TYPES.map((type: DiningType) => (
            <button
              key={type}
              className={cn({
                [styles['meal-tabs__button']]: true,
                [styles['meal-tabs__button--selected']]: diningType === type,
              })}
              type="button"
              aria-pressed={diningType === type}
              onClick={() => handleDiningTypeChange(type)}
            >
              {t(DINING_MEAL_KEYS[type])}
            </button>
          ))}
        </div>
      </div>

      <div>
        <DateNavigator />
      </div>
      <>
        <button type="button" className={styles['recommend-banner']} onClick={handleDiningToStore}>
          <div className={styles['recommend-banner__left']}>
            <StoreCtaIcon />
            <p className={styles['recommend-banner__text-left']}>{t('dining__main__nearby_restaurants__title')}</p>
          </div>
          <div className={styles['recommend-banner__right']}>
            <p className={styles['recommend-banner__text-right']}>{t('dining__main__nearby_restaurants__button')}</p>
            <ArrowBackNewIcon className={styles['recommend-banner__arrow']} />
          </div>
        </button>
      </>
      <div>
        <Suspense fallback={<div />}>
          <PCDiningBlocks diningType={diningType} isThisWeek={isThisWeek} />
        </Suspense>
        <span className={styles['pc-menu-blocks__caution']}>
          {t('dining__main__menu_operation_changes__description')}
        </span>
      </div>
    </div>
  );
}

export default function PCCafeteriaPage() {
  return (
    <Suspense fallback={<div />}>
      <PCCafeteriaComponent />
    </Suspense>
  );
}
