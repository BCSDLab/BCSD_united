import { Link, useLocation, useRouter } from '@tanstack/react-router';

import ChevronLeftIcon from 'assets/svg/Login/chevron-left.svg';
import MobileLogo from 'assets/svg/Login/mobile-logo.svg';
import KoinLogo from 'components/ui/KoinLogo';
import ROUTES from 'static/routes';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';

import styles from './Auth.module.scss';

function AuthLayout({ children }: { children: React.ReactNode }) {
  const router = useRouter();
  const routeLocation = useLocation();
  const isMobile = useMediaQuery();

  return (
    <div className={styles.template}>
      {routeLocation.pathname === ROUTES.Auth() && (
        <button
          type="button"
          className={styles['template__go-back']}
          onClick={() => router.history.back()}
          aria-label="뒤로가기"
        >
          <ChevronLeftIcon aria-hidden="true" focusable="false" />
        </button>
      )}
      <div className={styles.template__content}>
        {routeLocation.pathname === ROUTES.Auth() && (
          <Link className={styles.template__logo} to={ROUTES.Main()}>
            {isMobile ? <MobileLogo width={105} height={111} aria-label="KOIN" /> : <KoinLogo />}
          </Link>
        )}
        {children}
      </div>
    </div>
  );
}

export default AuthLayout;
