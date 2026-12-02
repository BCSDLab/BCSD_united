import { useRouter, useLocation } from '@tanstack/react-router';

import CloseIcon from 'assets/svg/close-icon-grey.svg';
import ROUTES from 'static/routes';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';
import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';
import { setRedirectPath } from 'utils/ts/auth';

import styles from './LoginRequiredModal.module.scss';

interface LoginRequiredProps {
  title: string;
  description: string;
  onClose: () => void;
  onLoginClick?: () => void;
  onCancelClick?: () => void;
  /** PC의 X 버튼으로 닫을 때 부른다. 바깥 클릭으로 닫을 때는 부르지 않는다. */
  onCloseIconClick?: () => void;
  enableRedirect?: boolean;
}

export default function LoginRequiredModal({
  title,
  description,
  onClose,
  onLoginClick,
  onCancelClick,
  onCloseIconClick,
  enableRedirect = true,
}: LoginRequiredProps) {
  const router = useRouter();
  const routeLocation = useLocation();
  const isMobile = useMediaQuery();
  const { backgroundRef } = useOutsideClick({ onOutsideClick: onClose });

  const sentences = description.split('.');

  const goLogin = () => {
    if (onLoginClick) onLoginClick();
    if (enableRedirect) setRedirectPath(`${routeLocation.href}`);
    onClose();
    router.navigate({ href: ROUTES.Auth() });
  };

  const cancel = () => {
    if (onCancelClick) onCancelClick();
    onClose();
  };

  return (
    <div className={styles.background} ref={backgroundRef}>
      <div className={styles.container}>
        {!isMobile && (
          <button
            className={styles.container__icon}
            type="button"
            aria-label="닫기 버튼"
            onClick={() => {
              onCloseIconClick?.();
              onClose();
            }}
          >
            <CloseIcon />
          </button>
        )}
        <div className={styles.container__header}>
          <div className={styles.container__title}>
            {title}
            <div>위해 로그인이 필요해요.</div>
          </div>
          <div className={styles.container__detail}>
            {sentences.map((sentence, index) => (
              <div key={`${sentence}-${String(index)}`}>
                {sentence}
                {index < sentences.length - 1 && '.'}
              </div>
            ))}
          </div>
        </div>
        <div className={styles.container__button}>
          <button type="button" className={styles['container__button--login']} onClick={goLogin}>
            로그인하기
          </button>
          <button type="button" className={styles['container__button--cancel']} onClick={cancel}>
            닫기
          </button>
        </div>
      </div>
    </div>
  );
}
