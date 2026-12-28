import { useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Link } from '@tanstack/react-router';

import type { CoopShopDetailResponse } from 'api/coopshop/entity';
import { coopshopQueries } from 'api/coopshop/queries';
import type { Dining, DiningPlace, DiningType } from 'api/dinings/entity';
import useDinings from 'components/cafeteria/hooks/useDinings';
import { filterDinings } from 'components/cafeteria/utils/filter';
import { DiningTime } from 'components/cafeteria/utils/time';
import { DINING_TYPE_MAP } from 'static/cafeteria';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import { useLanguage } from 'utils/language/useLanguage';
import useUiText from 'utils/language/useUiText';
import { parseSearch } from 'utils/routing/search';
import { useServerNow } from 'utils/ssr/useServerNow';
import { kstDateKey, kstDayOfWeek } from 'utils/ts/calendar';

import styles from './IndexMobileCafeteria.module.scss';

const mealTabs: DiningPlace[] = ['A코너', 'B코너', 'C코너', '능수관'];

const getDiningTimeLabel = (cafeteriaInfo: CoopShopDetailResponse, diningDate: Date, diningType: Dining['type']) => {
  const diningTypeLabel = DINING_TYPE_MAP[diningType];
  const dayOfWeek = kstDayOfWeek(diningDate);
  const dayLabel = dayOfWeek === 6 ? '토요일' : '평일';
  const schedule = cafeteriaInfo.opens.find((open) => open.day_of_week === dayLabel && open.type === diningTypeLabel);

  if (!schedule) return '';

  return `${schedule.open_time} - ${schedule.close_time}`;
};

interface MealCardProps {
  dining: Dining;
  diningLabel: string;
  href: string;
  onClick: () => void;
}

function MealCard({ dining, diningLabel, href, onClick }: MealCardProps) {
  const { language } = useLanguage();
  const menu = dining.menu.map((menuItem) => menuItem.name).join(' · ');

  return (
    <Link
      to={href.split('?')[0]}
      search={parseSearch(href.split('?')[1] ?? '')}
      className={styles['meal-card']}
      onClick={onClick}
    >
      <div className={styles['meal-card__meta']}>
        <span>{diningLabel}</span>
        <span>
          {dining.price_cash && `₩${dining.price_cash.toLocaleString(language)} · `}
          <strong>{dining.kcal}kcal</strong>
        </span>
      </div>
      <h3 className={styles['meal-card__title']}>{dining.display_place ?? dining.place}</h3>
      <p className={styles['meal-card__menu']}>{menu}</p>
    </Link>
  );
}

function IndexMobileCafeteria() {
  const t = useUiText();
  const logger = useLogger();
  const diningTime = new DiningTime(useServerNow());
  const diningDate = diningTime.generateDiningDate();
  const currentDiningType: DiningType = diningTime.getType();

  const carouselRef = useRef<HTMLDivElement>(null);
  const [selectedPlace, setSelectedPlace] = useState<DiningPlace>('A코너');

  const { dinings } = useDinings(diningDate);
  const { data: cafeteriaInfo } = useQuery(coopshopQueries.cafeteriaInfo());

  const filteredDinings = filterDinings(dinings, currentDiningType);
  const availableDinings = mealTabs
    .map((place) => filteredDinings.find((dining) => dining.place === place && dining.menu.length > 0))
    .filter((dining): dining is Dining => Boolean(dining));
  const diningLabel = cafeteriaInfo
    ? getDiningTimeLabel(cafeteriaInfo, diningDate, currentDiningType)
    : t('dining__home__operating_hours_unavailable__label');
  const cafeteriaLink = ROUTES.Cafeteria({ date: kstDateKey(diningDate), type: currentDiningType });
  const activePlace = availableDinings.some((dining) => dining.place === selectedPlace)
    ? selectedPlace
    : availableDinings[0]?.place;

  const handleMealCardClick = () => {
    logger.actionEventClick({
      event_name: 'DA2',
      event_label: 'main__main__meal__click',
      value: `${DINING_TYPE_MAP[currentDiningType]}_카드`,
    });
  };

  const handleTabClick = (place: DiningPlace) => {
    const diningIndex = availableDinings.findIndex((dining) => dining.place === place);

    logger.actionEventClick({
      event_name: 'DA2',
      event_label: 'main__main__corner__select',
      value: place,
      event_category: 'select',
    });
    setSelectedPlace(place);
    carouselRef.current?.children[diningIndex]?.scrollIntoView({
      behavior: 'smooth',
      block: 'nearest',
      inline: 'center',
    });
  };

  const handleCarouselScroll = () => {
    const carousel = carouselRef.current;
    const firstCard = carousel?.children[0] as HTMLElement | undefined;

    if (!carousel || !firstCard) return;

    const cardWidth = firstCard.offsetWidth;
    const cardGap = 12;
    const activeIndex = Math.round(carousel.scrollLeft / (cardWidth + cardGap));
    const activeDining = availableDinings[activeIndex];

    if (activeDining && activeDining.place !== activePlace) {
      setSelectedPlace(activeDining.place);
    }
  };

  return (
    <>
      <div
        ref={carouselRef}
        className={styles['meal-carousel']}
        role="group"
        aria-label={t(
          diningTime.isTodayDining() ? 'dining__home__today_menu__a11y' : 'dining__home__tomorrow_menu__a11y',
        )}
        onScroll={handleCarouselScroll}
      >
        {availableDinings.length > 0 ? (
          availableDinings.map((dining) => (
            <MealCard
              dining={dining}
              diningLabel={diningLabel}
              href={cafeteriaLink}
              onClick={handleMealCardClick}
              key={dining.id}
            />
          ))
        ) : (
          <Link
            to={cafeteriaLink.split('?')[0]}
            search={parseSearch(cafeteriaLink.split('?')[1] ?? '')}
            className={`${styles['meal-card']} ${styles['meal-card--empty']}`}
            onClick={handleMealCardClick}
          >
            <p className={styles['meal-card__empty-text']}>
              {t(diningTime.isTodayDining() ? 'dining__home__menu__empty' : 'dining__home__tomorrow_menu__empty')}
            </p>
          </Link>
        )}
      </div>

      {availableDinings.length > 0 && (
        <div className={styles['meal-tabs']} role="group" aria-label={t('dining__home__corner_selection__a11y')}>
          {availableDinings.map((dining) => (
            <button
              type="button"
              className={`${styles['meal-tabs__button']} ${
                dining.place === activePlace ? styles['meal-tabs__button--active'] : ''
              }`}
              key={dining.place}
              onClick={() => handleTabClick(dining.place)}
            >
              {dining.display_place ?? dining.place}
            </button>
          ))}
        </div>
      )}
    </>
  );
}

export default IndexMobileCafeteria;
