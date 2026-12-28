import type { Dining, DiningPlace, DiningType } from 'api/dinings/entity';
import SoldoutReportIcon from 'assets/svg/cafeteria/soldout-report-icon.svg';
import { useCafeteriaParams } from 'components/cafeteria/hooks/useCafeteriaParams';
import useDinings from 'components/cafeteria/hooks/useDinings';
import DetailImage from 'components/cafeteria/MobileCafeteriaPage/components/DetailImage';
import MobileMealImage from 'components/cafeteria/MobileCafeteriaPage/components/MobileMealImage';
import { filterDinings } from 'components/cafeteria/utils/filter';
import type { Portal } from 'components/modal/Modal/PortalProvider';
import { DINING_TYPE_MAP, SOLDOUT_REPORT_PLACES } from 'static/cafeteria';
import useLogger from 'utils/hooks/analytics/useLogger';
import useModalPortal from 'utils/hooks/layout/useModalPortal';
import useUiText from 'utils/language/useUiText';

import styles from './MobileDiningBlocks.module.css';

interface MobileDiningBlocksProps {
  diningType: DiningType;
  onReportSoldout?: (place: DiningPlace) => void;
}

export default function MobileDiningBlocks({ diningType, onReportSoldout }: MobileDiningBlocksProps) {
  const t = useUiText();
  const logger = useLogger();
  const portalManager = useModalPortal();
  const { date } = useCafeteriaParams();
  const { dinings } = useDinings(date.current());
  const filteredDinings = filterDinings(dinings, diningType);

  const handleImageClick = (dining: Dining) => {
    if (dining.image_url) {
      logger.actionEventClick({
        event_name: 'DA1',
        event_label: 'cafeteria__cafeteria__photo_view__open__click',
        value: `${DINING_TYPE_MAP[dining.type]}_${dining.place}`,
      });

      portalManager.open((portalOption: Portal) => (
        <DetailImage url={dining?.image_url} close={() => portalOption.close()} />
      ));
    }
  };

  return (
    <>
      {filteredDinings.map((dining) => (
        <div className={styles.category} key={dining.id}>
          <div className={styles['category__menu-list-row']}>
            <div className={styles.category__type}>
              <div className={styles['category__type--title']}>
                {dining.display_place ?? dining.place}
                {onReportSoldout && SOLDOUT_REPORT_PLACES.includes(dining.place) && (
                  <button
                    type="button"
                    className={styles['category__report-button']}
                    aria-label={t('dining__main__corner_report__a11y', {
                      corner_name: dining.display_place ?? dining.place,
                    })}
                    onClick={() => onReportSoldout(dining.place)}
                  >
                    <SoldoutReportIcon />
                  </button>
                )}
                {dining.soldout_at && (
                  <span className={styles['category__block--sold-out']}>{t('dining__shared__sold_out__label')}</span>
                )}
                {!dining.soldout_at && dining.changed_at && (
                  <span className={styles['category__block--changed']}>{t('dining__shared__changed__label')}</span>
                )}
              </div>
              <div className={styles.category__details}>
                <div className={styles.category__calorie}>
                  {!!dining.kcal && t('dining__main__calories__label', { kcal: String(dining.kcal) })}
                  {!!dining.kcal && !!dining.price_card && !!dining.price_cash && ' • '}
                </div>
                <div className={styles.category__price}>
                  {!!dining.price_cash &&
                    !!dining.price_card &&
                    t('dining__main__cash_card_price__label', {
                      cash_price: dining.price_cash,
                      card_price: dining.price_card,
                    })}
                  {!!dining.price_cash &&
                    !dining.price_card &&
                    t('dining__main__price__label', { price: dining.price_cash })}
                  {!dining.price_cash &&
                    !!dining.price_card &&
                    t('dining__main__price__label', { price: dining.price_card })}
                </div>
              </div>
            </div>
            <div className={styles['category__menu-list']}>
              <ul>
                {dining.menu.map((menuItem) => (
                  <li className={styles.category__menu} key={menuItem.id}>
                    {menuItem.name}
                  </li>
                ))}
              </ul>
              <MobileMealImage dining={dining} handleImageClick={handleImageClick} />
            </div>
          </div>
        </div>
      ))}
    </>
  );
}
