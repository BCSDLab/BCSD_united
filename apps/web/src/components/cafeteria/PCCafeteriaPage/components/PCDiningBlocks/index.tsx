import type { Dining, DiningType } from 'api/dinings/entity';
import { useCafeteriaParams } from 'components/cafeteria/hooks/useCafeteriaParams';
import useDinings from 'components/cafeteria/hooks/useDinings';
import DetailModal from 'components/cafeteria/PCCafeteriaPage/components/DetailModal';
import PCMealImage from 'components/cafeteria/PCCafeteriaPage/components/PCMealImage';
import { filterDinings } from 'components/cafeteria/utils/filter';
import type { Portal } from 'components/modal/Modal/PortalProvider';
import { DINING_TYPE_MAP } from 'static/cafeteria';
import useLogger from 'utils/hooks/analytics/useLogger';
import useModalPortal from 'utils/hooks/layout/useModalPortal';
import useUiText from 'utils/language/useUiText';

import styles from './PCDiningBlocks.module.css';

interface PCDiningBlocksProps {
  diningType: DiningType;
  isThisWeek: boolean;
}

export default function PCDiningBlocks({ diningType, isThisWeek }: PCDiningBlocksProps) {
  const t = useUiText();
  const logger = useLogger();
  const portalManager = useModalPortal();
  const { date } = useCafeteriaParams();
  const { dinings } = useDinings(date.current());
  const filteredDinings = filterDinings(dinings, diningType);

  const handleImageClick = (dining: Dining) => {
    if (!dining.image_url) return;

    logger.actionEventClick({
      event_name: 'DA1',
      event_label: 'cafeteria__cafeteria__photo_view__open__click',
      value: `${DINING_TYPE_MAP[dining.type]}_${dining.place}`,
    });

    portalManager.open((portalOption: Portal) => <DetailModal dining={dining} closeModal={portalOption.close} />);
  };

  return (
    <div className={styles.grid}>
      {filteredDinings.map((dining) => (
        <div className={styles.block} key={dining.id}>
          <div className={styles.header}>
            <div className={styles.header__place}>{dining.display_place ?? dining.place}</div>
            <div className={styles.header__detail}>
              {!!dining.kcal && t('dining__main__calories__label', { kcal: String(dining.kcal) })}
              {!!dining.kcal && !!dining.price_card && !!dining.price_cash && '•'}
              {!!dining.price_card &&
                !!dining.price_cash &&
                t('dining__main__photo_card_cash_price__label', {
                  card_price: dining.price_card,
                  cash_price: dining.price_cash,
                })}
            </div>
            {dining.soldout_at && (
              <span className={`${styles.header__chip} ${styles['header__chip--sold-out']}`}>
                {t('dining__shared__sold_out__label')}
              </span>
            )}
            {!dining.soldout_at && dining.changed_at && (
              <span className={`${styles.header__chip} ${styles['header__chip--changed']}`}>
                {t('dining__shared__changed__label')}
              </span>
            )}
          </div>

          <div className={styles.content}>
            <PCMealImage dining={dining} isThisWeek={isThisWeek} handleImageClick={handleImageClick} />
            <div className={styles.content__menu}>
              {dining.menu.map((menuItem) => (
                <div key={menuItem.id}>{menuItem.name}</div>
              ))}
            </div>
          </div>
        </div>
      ))}
    </div>
  );
}
