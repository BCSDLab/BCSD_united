import { Link, useLocation, useRouter } from '@tanstack/react-router';

import MobileLogo from 'assets/svg/Login/mobile-logo.svg';
import Image from 'components/ui/Image';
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
        <button type="button" className={styles['template__go-back']} onClick={() => router.history.back()}>
          <Image
            className={styles['template__left-arrow-image']}
            src="https://static.koreatech.in/assets/ic-room/left-arrow.png"
            alt="go back logo"
            width={30}
            height={30}
          />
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
