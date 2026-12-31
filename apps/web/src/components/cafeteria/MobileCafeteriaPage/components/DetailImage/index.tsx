import CloseIcon from 'assets/svg/modal-close-icon.svg';
import Image from 'components/ui/Image';
import { useBodyScrollLock } from 'utils/hooks/ui/useBodyScrollLock';
import { useEscapeKeyDown } from 'utils/hooks/ui/useEscapeKeyDown';
import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';
import useUiText from 'utils/language/useUiText';

import styles from './DetailImage.module.css';

interface DetailModalProps {
  url: string | null;
  close: () => void;
}

export default function DetailModal({ url, close }: DetailModalProps) {
  const t = useUiText();
  const { backgroundRef } = useOutsideClick({ onOutsideClick: close });
  useEscapeKeyDown({ onEscape: close });
  useBodyScrollLock();

  if (!url) return <div />;

  return (
    <div className={styles.photo} ref={backgroundRef}>
      <div className={styles.photo__content}>
        <button
          type="button"
          aria-label={t('dining__main__photo_close__a11y')}
          className={styles.photo__close}
          onClick={close}
        >
          <CloseIcon />
        </button>
        <div className={styles.photo__image}>
          <Image src={url} alt={t('dining__main__photo_detail_image__a11y')} fill priority sizes="calc(100vw - 48px)" />
        </div>
      </div>
    </div>
  );
}
