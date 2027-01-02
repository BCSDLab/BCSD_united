import type { Dining } from 'api/dinings/entity';
import NoMeals from 'assets/svg/no-meals-pc.svg';
import Image from 'components/ui/Image';
import useUiText from 'utils/language/useUiText';

import styles from './PCMealImage.module.css';

interface PCMealImageProps {
  dining: Dining;
  isThisWeek: boolean;
  handleImageClick: (dining: Dining) => void;
}

export default function PCMealImage({ dining, isThisWeek, handleImageClick }: PCMealImageProps) {
  const t = useUiText();
  const cornerName = dining.display_place ?? dining.place;
  const isABC = ['A코너', 'B코너', 'C코너'].includes(dining.place);
  const hasImage = !!dining.image_url;
  const isBreakfast = dining.type === 'BREAKFAST';
  const isBoxVisible = isThisWeek && isABC && (!isBreakfast || hasImage);
  if (!isBoxVisible) return null;
  if (!hasImage) return <span className={styles['photo-status']}>{t('dining__main__photo_unavailable__label')}</span>;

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
        src={dining.image_url!}
        alt={t('dining__main__meal_photo__a11y', { corner_name: cornerName })}
        width={252}
        height={158}
        sizes="(max-width: 1184px) 30vw, 318px"
        className={styles.image__img}
      />
    </button>
  );
}
