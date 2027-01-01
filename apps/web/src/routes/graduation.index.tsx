import React, { lazy, useEffect, useRef, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { createFileRoute, ClientOnly } from '@tanstack/react-router';

import { graduationCalculatorQueries } from 'api/graduationCalculator/queries';
import AcademicCapIcon from 'assets/svg/academic-cap-icon.svg';
import BubbleTailBottom from 'assets/svg/bubble-tail-bottom.svg';
import CloseIcon from 'assets/svg/common/close/close-icon-grey.svg';
import QuestionMarkIcon from 'assets/svg/question-mark-icon.svg';
import CalculatorHelpModal from 'components/GraduationCalculatorPage/CalculatorHelpModal';
import CourseTable from 'components/GraduationCalculatorPage/components/CourseTable';
import ExcelUploader from 'components/GraduationCalculatorPage/components/ExcelUploader';
import GeneralCourse from 'components/GraduationCalculatorPage/components/GeneralCourse';
import GraduationCalculatorAuthModal from 'components/GraduationCalculatorPage/components/GraduationCalculatorAuthModal';
import StudentForm from 'components/GraduationCalculatorPage/components/StudentForm';
import {
  agreementMessages,
  classifyAgreementFailure,
  agreementReadFailure,
  hasCurrentAgreement,
} from 'components/GraduationCalculatorPage/hooks/agreementState';
import useAgreeGraduationCreidts from 'components/GraduationCalculatorPage/hooks/useAgreeGraduationCreidts';
import PageLayout from 'components/layout';
import Suspense from 'components/ssr/SSRSuspense';
import useTimetableFrameList from 'components/TimetablePage/hooks/useTimetableFrameList';
import useTotalGrades from 'components/TimetablePage/hooks/useTotalGrades';
import useLogger from 'utils/hooks/analytics/useLogger';
import useModalPortal from 'utils/hooks/layout/useModalPortal';
import useBooleanState from 'utils/hooks/state/useBooleanState';
import { useUser } from 'utils/hooks/state/useUser';
import { useScrollLock } from 'utils/hooks/ui/useScrollLock';
import { useLanguage } from 'utils/language/useLanguage';
import { isomorphicSessionStorage } from 'utils/ts/env';
import { useSemester } from 'utils/zustand/semester';

import styles from 'pages/graduation/GraduationCalculatorPage.module.scss';

const CreditChartContent = lazy(() => import('components/GraduationCalculatorPage/components/CreditChart'));

function CreditChart(props: React.ComponentProps<typeof CreditChartContent>) {
  return (
    <ClientOnly fallback={null}>
      <CreditChartContent {...props} />
    </ClientOnly>
  );
}

function GraduationCalculatorComponent({ userId }: { userId: number | null }) {
  const isLoggedIn = userId !== null;
  const { language } = useLanguage();
  const messages = agreementMessages[language];
  const [confirmed, setConfirmed] = useState(false);
  const submitting = useRef(false);
  const semester = useSemester();
  const { lock, unlock } = useScrollLock(false);
  const { data: timetableFrameList } = useTimetableFrameList(semester);
  const [isTooltipOpen, openTooltip, closeTooltip] = useBooleanState(false);
  const mainFrame = timetableFrameList.find((frame) => frame.is_main === true);
  const agreement = useAgreeGraduationCreidts();
  const status = useQuery(graduationCalculatorQueries.agreement(userId));
  const agreed = hasCurrentAgreement(isLoggedIn, status.data?.agreed, status.error);
  const failure = agreement.isError ? classifyAgreementFailure(agreement.error) : null;
  const canAgree =
    status.isSuccess && !status.data.agreed && !status.isFetching && (failure === null || failure === 'missingInfo');
  const currentFrameIndex = mainFrame?.id ? mainFrame.id : 0;
  const { data: totalGrades } = useTotalGrades(currentFrameIndex);
  const portalManager = useModalPortal();

  const submitAgreement = () => {
    if (!isLoggedIn || !canAgree || !confirmed || agreement.isPending || submitting.current) return;
    submitting.current = true;
    agreement.mutate(undefined, {
      onSuccess: () => setConfirmed(false),
      onSettled: () => {
        submitting.current = false;
      },
    });
  };

  const handleAcademicInfoSaved = () => {
    if (failure === 'missingInfo' && !submitting.current) agreement.reset();
  };

  const checkAgreement = async () => {
    if (submitting.current || status.isFetching) return;
    const result = await status.refetch();
    if (result.isSuccess) agreement.reset();
  };

  const agreementNotice = () => {
    if (agreement.isPending) return messages.submitting;
    if (status.isPending || status.isFetching) return messages.checking;
    if (status.isError) return messages[agreementReadFailure(status.error)];

    return messages[failure ?? 'required'];
  };

  const closeInfo = () => {
    portalManager.close();
    unlock();
  };

  const handleInformationClick = () => {
    portalManager.open(() => <CalculatorHelpModal closeInfo={closeInfo} />);
  };

  useEffect(() => {
    if (isLoggedIn) openTooltip();
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 마운트 시 1회만 툴팁을 연다
  }, []);

  useEffect(() => {
    if (!isLoggedIn) return;

    const isFirstVisit = isomorphicSessionStorage.getItem('visitedGraduationPage');

    if (!isFirstVisit) {
      isomorphicSessionStorage.setItem('visitedGraduationPage', 'true');

      portalManager.open(() => <CalculatorHelpModal closeInfo={closeInfo} />);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- isLoggedIn 변경 시에만 최초 방문 여부를 재확인
  }, [isLoggedIn]);

  const logger = useLogger();
  const handlePopState = React.useCallback(() => {
    if (isomorphicSessionStorage.getItem('swipeToBack') === 'true') {
      logger.actionEventSwipe({
        team: 'USER',
        event_label: 'graduation_calculator_back',
        value: '탈출_OS 스와이프',
      });
      history.back();

      return;
    }
    logger.actionEventClick({
      team: 'USER',
      event_label: 'graduation_calculator_back',
      value: '탈출_뒤로가기',
    });
  }, [logger]);

  React.useEffect(() => {
    window.addEventListener('popstate', handlePopState);

    return () => {
      window.removeEventListener('popstate', handlePopState);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- 마운트 시 1회만 리스너 등록 (handlePopState는 React Compiler가 참조를 안정화함)
  }, []);

  return (
    <div className={styles.page}>
      <div className={styles.graduation}>
        <div className={styles.header}>
          <div className={styles['header__cap-icon']}>
            <AcademicCapIcon />
          </div>
          <h1 className={styles.header__title}>졸업학점 계산기</h1>
          <button
            type="button"
            onClick={() => {
              handleInformationClick();
              lock();
            }}
            className={styles['header__question-icon']}
          >
            <QuestionMarkIcon />
          </button>
          {isTooltipOpen && (
            <div className={styles.tooltip}>
              <div className={styles['tooltip-content']}>
                이곳을 눌러
                <strong> 가이드</strong>를 확인할 수 있어요.
              </div>
              <button
                type="button"
                aria-label="close"
                className={styles['tooltip-close']}
                onClick={() => {
                  closeTooltip();
                }}
              >
                <CloseIcon />
              </button>
              <div className={styles['tooltip-asset']}>
                <BubbleTailBottom />
              </div>
            </div>
          )}
        </div>
        {isLoggedIn && !agreed && (
          <section className={styles.agreement} aria-label={messages.title}>
            <h2>{messages.title}</h2>
            <p aria-live="polite">{agreementNotice()}</p>
            {canAgree ? (
              <div className={styles.agreement__consent}>
                <label>
                  <input
                    type="checkbox"
                    checked={confirmed}
                    onChange={(event) => setConfirmed(event.target.checked)}
                    disabled={agreement.isPending}
                  />
                  {messages.confirm}
                </label>
                <button type="button" onClick={submitAgreement} disabled={!confirmed || agreement.isPending}>
                  {agreement.isPending ? messages.submitting : messages.agree}
                </button>
              </div>
            ) : (
              !status.isFetching &&
              !agreement.isPending && (
                <button type="button" onClick={checkAgreement}>
                  {messages.checkAgain}
                </button>
              )
            )}
          </section>
        )}
        <div className={styles.content}>
          <div className={styles.content__inputs}>
            {isLoggedIn && <StudentForm onSaved={handleAcademicInfoSaved} />}
            {agreed && <CourseTable frameId={currentFrameIndex} />}
            {agreed && <ExcelUploader />}
          </div>
          {agreed && (
            <div className={styles.content__results}>
              <div className={styles.content__description}>
                <p className={styles['content__description-title']}>
                  <a
                    href="https://portal.koreatech.ac.kr"
                    className={styles['content__description-title--link']}
                    target="_blank"
                    rel="noreferrer"
                  >
                    아우누리
                  </a>
                  에서 받은 엑셀을 넣을 수 있어요.
                </p>
                <p className={styles['content__description-title']}>
                  이수구분 등 잘못된 정보를 정정하면 아래의 그래프에 바로 적용돼요.
                </p>
              </div>
              <GeneralCourse />
              <CreditChart totalGrades={totalGrades ?? 0} />
            </div>
          )}
        </div>
      </div>
      {!isLoggedIn && <GraduationCalculatorAuthModal />}
    </div>
  );
}

function ViewerCalculator() {
  const { data: user } = useUser();

  // 계정이 바뀌면 이전 사용자의 동의 체크·제출 상태와 입력값을 모두 폐기한다.
  return <GraduationCalculatorComponent key={user?.id ?? 'guest'} userId={user?.id ?? null} />;
}

function GraduationCalculatorPage() {
  return (
    <Suspense fallback={null}>
      <ViewerCalculator />
    </Suspense>
  );
}

export const Route = createFileRoute('/graduation/')({
  validateSearch: (search: Record<string, unknown>) => search as Record<string, string | string[] | undefined>,
  component: RouteComponent,
});

function RouteComponent() {
  const page = <GraduationCalculatorPage />;

  return <PageLayout>{page}</PageLayout>;
}
