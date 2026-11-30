import type { NamingRuleEventLabel } from 'lib/gtag';
import useLogger from 'utils/hooks/analytics/useLogger';
import useMediaQuery from 'utils/hooks/layout/useMediaQuery';

type ClubLoginPopupScreen = 'club_list' | 'club_detail';

/** 동아리 명세는 PC 웹만 정의하므로 모바일에서는 보내지 않는다. */
function useClubLogger() {
  const logger = useLogger();
  const isMobile = useMediaQuery();

  const logClub = (event_label: NamingRuleEventLabel, value: string, event_category: 'click' | 'select' = 'click') => {
    if (isMobile) return;
    logger.actionEventClick({ event_name: 'DA1', event_label, value, event_category });
  };

  const getLoginPopupLogProps = (screen: ClubLoginPopupScreen) => {
    const logClose = () => logClub(`account__${screen}__login_popup__close__click`, '닫기');

    return {
      onLoginClick: () => logClub(`account__${screen}__login_popup__login_entry__click`, '로그인하기'),
      onCancelClick: logClose,
      onCloseIconClick: logClose,
    };
  };

  return { logClub, getLoginPopupLogProps };
}

export default useClubLogger;
