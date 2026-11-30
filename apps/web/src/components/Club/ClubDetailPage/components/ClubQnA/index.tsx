import type { Dispatch, SetStateAction } from 'react';

import ClubQnACard from 'components/Club/ClubDetailPage/components/ClubQnACard';
import useClubQnA from 'components/Club/ClubDetailPage/hooks/useClubQnA';
import useClubLogger from 'components/Club/hooks/useClubLogger';
import useIsLoggedIn from 'utils/hooks/state/useIsLoggedIn';

import styles from './ClubQnA.module.scss';

interface ClubQnAProps {
  isManager: boolean;
  openModal: () => void;
  clubId: number | string | undefined;
  openAuthModal: () => void;
  setQnA: Dispatch<SetStateAction<string>>;
  setReplyId: Dispatch<SetStateAction<number>>;
}

export default function ClubQnA({ isManager, openModal, clubId, openAuthModal, setQnA, setReplyId }: ClubQnAProps) {
  const { clubQnAData } = useClubQnA(clubId);
  const isLoggedIn = useIsLoggedIn();
  const { logClub } = useClubLogger();
  const hadleClickAddButton = () => {
    logClub('club__club_detail__qna_write__entry__click', '질의응답 추가');
    if (!isLoggedIn) {
      openAuthModal();
    } else {
      setQnA('create');
      openModal();
    }
  };

  return (
    <div className={styles.layout}>
      {!isManager && (
        <div className={styles['create-button__container']}>
          <button type="button" className={styles['create-button']} onClick={hadleClickAddButton}>
            Q&A 추가
          </button>
        </div>
      )}

      {clubQnAData?.qnas.map((item) => (
        <ClubQnACard
          key={item.id}
          clubQnAData={item}
          clubId={clubId}
          isManager={isManager}
          openModal={openModal}
          setQnA={setQnA}
          setReplyId={setReplyId}
        />
      ))}
    </div>
  );
}
