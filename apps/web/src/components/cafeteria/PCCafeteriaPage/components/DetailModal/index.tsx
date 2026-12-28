import type { Dining } from 'api/dinings/entity';
import CloseIcon from 'assets/svg/modal-close-icon.svg';
import Image from 'components/ui/Image';
import { useBodyScrollLock } from 'utils/hooks/ui/useBodyScrollLock';
import { useEscapeKeyDown } from 'utils/hooks/ui/useEscapeKeyDown';
import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';
import useUiText from 'utils/language/useUiText';

import styles from './DetailModal.module.css';

interface DetailModalProps {
  dining: Dining | null;
  closeModal: () => void;
}

export default function DetailModal({ dining, closeModal }: DetailModalProps) {
  const t = useUiText();
  const { backgroundRef } = useOutsideClick({ onOutsideClick: closeModal });
  useEscapeKeyDown({ onEscape: closeModal });
  useBodyScrollLock();

  if (!dining) return <div />;

  return (
    <div className={styles.background} ref={backgroundRef}>
      <div className={styles.modal}>
        <div className={styles['modal-header']}>
          <div className={styles['modal-header__place-chip']}>
            <div className={styles['modal-header__place']}>{dining.display_place ?? dining.place}</div>
            {dining.soldout_at && (
              <span className={`${styles['modal-header__chip']} ${styles['modal-header__chip--sold-out']}`}>
                {t('dining__shared__sold_out__label')}
              </span>
            )}
            {!dining.soldout_at && dining.changed_at && (
              <span className={`${styles['modal-header__chip']} ${styles['modal-header__chip--changed']}`}>
                {t('dining__main__photo_changed__label')}
              </span>
            )}
          </div>
          <div className={styles['modal-header__detail']}>
            {!!dining.kcal && t('dining__main__calories__label', { kcal: String(dining.kcal) })}
            {!!dining.kcal && !!dining.price_card && !!dining.price_cash && '•'}
            {!!dining.price_card &&
              !!dining.price_cash &&
              t('dining__main__photo_card_cash_price__label', {
                card_price: dining.price_card,
                cash_price: dining.price_cash,
              })}
          </div>
          <button
            type="button"
            aria-label={t('dining__main__photo_close__a11y')}
            className={styles['modal-header__close']}
            onClick={() => closeModal()}
          >
            <CloseIcon />
          </button>
        </div>
        {dining.image_url && (
          <Image
            src={dining.image_url}
            alt={t('dining__main__meal_photo__a11y', { corner_name: dining.display_place ?? dining.place })}
            priority
            sizes="(max-width: 740px) calc(100vw - 68px), 672px"
            className={styles.modal__image}
          />
        )}
      </div>
    </div>
  );
}
