import { Link } from '@tanstack/react-router';

import FaceIcon from 'assets/svg/face-icon.svg';
import LockIcon from 'assets/svg/lock-icon.svg';
import MagnifyingGlassIcon from 'assets/svg/Login/magnifying-glass.svg';
import ROUTES from 'static/routes';
import useLogger from 'utils/hooks/analytics/useLogger';
import { useSessionLogger } from 'utils/hooks/analytics/useSessionLogger';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';

import styles from './AdditionalLink.module.scss';

export default function AdditionalLink() {
  const logger = useLogger();
  const sessionLogger = useSessionLogger();
  const isMobile = useMediaQuery();

  const onClickFindId = () => {
    logger.actionEventClick({
      event_name: 'DA2',
      event_label: 'account__login__account_recovery__id_entry__click',
      value: '아이디 찾기',
    });
  };

  const onClickFindPassword = () => {
    logger.actionEventClick({
      event_name: 'DA2',
      event_label: 'account__login__account_recovery__password_entry__click',
      value: '비밀번호 찾기',
    });
  };

  if (isMobile) {
    return (
      <div className={styles.help}>
        <Link className={styles.help__link} to={ROUTES.AuthFindID()} onClick={onClickFindId}>
          <MagnifyingGlassIcon />
          아이디 찾기
        </Link>
        <Link className={styles.help__link} to={ROUTES.AuthFindPW({ step: '계정인증' })} onClick={onClickFindPassword}>
          <LockIcon />
          비밀번호 찾기
        </Link>
        <Link
          className={styles.help__link}
          to={ROUTES.Main()}
          onClick={() => {
            logger.actionEventClick({
              team: 'USER',
              event_label: 'login',
              value: '메인 페이지',
            });
          }}
        >
          <FaceIcon />
          둘러보기
        </Link>
      </div>
    );
  }

  return (
    <div className={styles.help}>
      <Link className={styles.help__link} to={ROUTES.AuthFindID()} onClick={onClickFindId}>
        아이디 찾기
      </Link>
      <Link className={styles.help__link} to={ROUTES.AuthFindPW({ step: '계정인증' })} onClick={onClickFindPassword}>
        비밀번호 찾기
      </Link>
      <Link
        className={styles.help__link}
        to={ROUTES.AuthSignup({ currentStep: '약관동의' })}
        onClick={() => {
          sessionLogger.actionSessionEvent({
            session_name: 'sign_up',
            event_name: 'DA2',
            event_label: 'account__login__sign_up__entry__click',
            value: '회원가입 시작',
          });
        }}
      >
        회원가입
      </Link>
    </div>
  );
}
