import { createContext, createElement, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';

import type { Semester } from 'api/timetable/entity';
import { TIMETABLE_SEMESTER_COOKIE_KEY } from 'static/url';
import { getRecentSemester, getSemesterFromQuery } from 'utils/timetable/semester';
import { parseSemesterCookie, writeSemesterCookie } from 'utils/timetable/semesterCookie';
import { deleteCookie, getCookie, getCookieDomain } from 'utils/ts/cookie';
import { isomorphicLocalStorage } from 'utils/ts/env';

interface State {
  semester: Semester;
  explicit: boolean;
}

function readLegacySemester(): Semester | null {
  const saved = isomorphicLocalStorage.getJSONItem<{ state?: { semester?: Semester } } | null>('semester', null);

  return getSemesterFromQuery(String(saved?.state?.semester?.year), saved?.state?.semester?.term);
}

// 전역 선호와 요청별 화면을 분리한다. 계정의 기본 학기와 자동 보정 결과는 저장하지 않는다.
const preference = createStore<State>(() => ({ semester: getRecentSemester(), explicit: false }));
// 시간표 로더와 같은 선택을 사용하고 쿠키가 없을 때만 이전 저장값을 복구한다.
const cookieSemester = parseSemesterCookie(getCookie(TIMETABLE_SEMESTER_COOKIE_KEY));
const saved = cookieSemester ?? readLegacySemester();
if (saved) {
  preference.setState({ semester: saved, explicit: true });
  if (!cookieSemester) writeSemesterCookie(saved);
}

const SemesterContext = createContext<StoreApi<State>>(preference);

function sameSemester(a: Semester, b: Semester | null) {
  return a.year === b?.year && a.term === b.term;
}

/** SSR·하이드레이션·클라이언트 이동 모두 로더가 결정한 학기로 시작한다. */
export function SemesterProvider({
  initialSemester,
  hasExplicitPreference,
  children,
}: {
  initialSemester: Semester;
  hasExplicitPreference: boolean;
  children?: ReactNode;
}) {
  const [view] = useState(() =>
    createStore<State>(() => ({ semester: initialSemester, explicit: hasExplicitPreference })),
  );

  useEffect(() => {
    if (hasExplicitPreference) return;
    const legacy = readLegacySemester();
    if (legacy) view.setState({ semester: legacy, explicit: true });
  }, [hasExplicitPreference, view]);

  return createElement(SemesterContext.Provider, { value: view }, children);
}

export const useSemester = () => useStore(useContext(SemesterContext), (state) => state.semester);
export const useHasSemesterSelection = () => useStore(useContext(SemesterContext), (state) => state.explicit);

export function useSemesterAction() {
  const view = useContext(SemesterContext);
  const updateSemester = useCallback(
    (semester: Semester) => {
      if (view !== preference) view.setState({ semester, explicit: true });
      preference.setState({ semester, explicit: true });
      // 기존 Zustand persist 형식을 유지해 다른 화면과 이전 버전에서도 읽을 수 있다.
      isomorphicLocalStorage.setJSONItem('semester', { state: { semester }, version: 0 });
      writeSemesterCookie(semester);
    },
    [view],
  );
  const resetSemester = useCallback(
    (invalid: Semester, semester: Semester) => {
      if (!sameSemester(invalid, view.getState().semester)) return;
      if (sameSemester(invalid, parseSemesterCookie(getCookie(TIMETABLE_SEMESTER_COOKIE_KEY)))) {
        deleteCookie(TIMETABLE_SEMESTER_COOKIE_KEY, { domain: getCookieDomain() });
      }
      if (sameSemester(invalid, readLegacySemester())) isomorphicLocalStorage.removeItem('semester');
      if (view !== preference && sameSemester(invalid, preference.getState().semester)) {
        preference.setState({ semester, explicit: false });
      }
      view.setState({ semester, explicit: false });
    },
    [view],
  );

  return { updateSemester, resetSemester };
}
