import { useLocation } from '@tanstack/react-router';

import { useOutsideClick } from 'utils/hooks/ui/useOutsideClick';
import { redirectToLogin } from 'utils/ts/auth';

import styles from './InducingLoginModal.module.scss';

interface InducingLoginModalProps {
  actionTitle: string;
  detailExplanation: string;
  title?: string;
  cancelLabel?: string;
  loginLabel?: string;
  onClose: () => void;
  /** 로그인하기 버튼을 누를 때. 바깥 클릭으로 닫힐 때는 부르지 않는다 */
  onLoginClick?: () => void;
  /** 취소하기 버튼을 누를 때. 바깥 클릭으로 닫힐 때는 부르지 않는다 */
  onCancelClick?: () => void;
}

function InducingLoginModal({
  actionTitle,
  detailExplanation,
  title,
  cancelLabel = '취소하기',
  loginLabel = '로그인하기',
  onClose,
  onLoginClick,
  onCancelClick,
}: InducingLoginModalProps) {
  const routeLocation = useLocation();
  const { backgroundRef } = useOutsideClick({ onOutsideClick: onClose });

  const sentences = detailExplanation.split('.');

  const goLogin = () => {
    onLoginClick?.();
    onClose();
    redirectToLogin(routeLocation.href);
  };

  return (
    <div className={styles.background} ref={backgroundRef}>
      <div className={styles.container}>
        <div className={styles.container__text}>
          <div className={styles.container__title}>
            {title ?? (
              <>
                {`${actionTitle} 시 `}
                <span className={styles['container__title--login-text']}>로그인</span>을 해주세요.
              </>
            )}
          </div>
          <div className={styles.container__detail}>
            {sentences.map((sentence, index) => (
              // eslint-disable-next-line react/no-array-index-key -- 고정 문자열을 '.'로 분리한 정적 목록이라 재정렬/삽입이 없다.
              <div key={index}>
                {sentence}
                {index < sentences.length - 1 && '.'}
              </div>
            ))}
          </div>
        </div>
        <div className={styles.container__button}>
          <button
            type="button"
            className={styles['container__button--cancel']}
            onClick={() => {
              onCancelClick?.();
              onClose();
            }}
          >
            {cancelLabel}
          </button>
          <button type="button" className={styles['container__button--login']} onClick={goLogin}>
            {loginLabel}
          </button>
        </div>
      </div>
    </div>
  );
}

export default InducingLoginModal;
