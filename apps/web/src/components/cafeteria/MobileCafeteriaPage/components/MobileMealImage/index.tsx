import type { Dining } from 'api/dinings/entity';
import NoMeals from 'assets/svg/no-meals-mobile.svg';
import Image from 'components/ui/Image';
import useUiText from 'utils/language/useUiText';

import styles from './MobileMealImage.module.css';

interface MobileMealImageProps {
  dining: Dining;
  handleImageClick: (dining: Dining) => void;
}

export default function MobileMealImage({ dining, handleImageClick }: MobileMealImageProps) {
  const t = useUiText();
  const cornerName = dining.display_place ?? dining.place;
  const isABC = ['A코너', 'B코너', 'C코너'].includes(dining.place);
  const hasImage = !!dining.image_url;
  const isBreakfast = dining.type === 'BREAKFAST';
  const isBoxVisible = isABC && (!isBreakfast || hasImage);
  if (!isBoxVisible) return null;
  if (!hasImage) return <span className={styles['no-image']}>{t('dining__main__photo_unavailable__label')}</span>;

  return (
    <button
      type="button"
      className={styles.image}
      aria-label={t('dining__main__photo_open__a11y', { corner_name: cornerName })}
      onClick={() => handleImageClick(dining)}
    >
      {dining.soldout_at && (
        <span className={styles['image--sold-out']}>
          <NoMeals />
          {t('dining__main__sold_out_menu__description')}
        </span>
      )}
      <Image
        className={styles.image__img}
        src={dining.image_url!}
        alt={t('dining__main__meal_photo__a11y', { corner_name: cornerName })}
        width={310}
        height={222}
        sizes="calc(100vw - 66px)"
      />
    </button>
  );
}
