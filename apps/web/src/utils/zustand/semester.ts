import { createContext, createElement, useCallback, useContext, useEffect, useState, type ReactNode } from 'react';
import { createStore, useStore, type StoreApi } from 'zustand';
import { persist } from 'zustand/middleware';

import type { Semester } from 'api/timetable/entity';
import { TIMETABLE_SEMESTER_COOKIE_KEY } from 'static/url';
import { getRecentSemester, getSemesterFromQuery } from 'utils/timetable/semester';
import { writeSemesterCookie } from 'utils/timetable/semesterCookie';
import { getCookie } from 'utils/ts/cookie';
import { isomorphicLocalStorage } from 'utils/ts/env';

interface State {
  semester: Semester;
}

function readLegacySemester(): Semester | null {
  const saved = isomorphicLocalStorage.getJSONItem<{ state?: State } | null>('semester', null);

  return getSemesterFromQuery(String(saved?.state?.semester?.year), saved?.state?.semester?.term);
}

// 다른 페이지와 공유하는 영속 스토어에는 직접 선택한 학기만 저장한다.
const preference = createStore<State>()(
  persist(() => ({ semester: getRecentSemester() }), {
    name: 'semester',
    onRehydrateStorage: () => () => {
      if (getCookie(TIMETABLE_SEMESTER_COOKIE_KEY)) return;
      const legacy = readLegacySemester();
      if (legacy) writeSemesterCookie(legacy);
    },
  }),
);

const SemesterContext = createContext<StoreApi<State>>(preference);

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
  const [view] = useState(() => createStore<State>(() => ({ semester: initialSemester })));

  useEffect(() => {
    if (hasExplicitPreference) return;
    const legacy = readLegacySemester();
    if (legacy) view.setState({ semester: legacy });
  }, [hasExplicitPreference, view]);

  return createElement(SemesterContext.Provider, { value: view }, children);
}

export const useSemester = () => useStore(useContext(SemesterContext), (state) => state.semester);

export function useSemesterAction() {
  const view = useContext(SemesterContext);
  const updateSemester = useCallback(
    (semester: Semester) => {
      if (view !== preference) view.setState({ semester });
      preference.setState({ semester });
      writeSemesterCookie(semester);
    },
    [view],
  );
  const resetSemester = useCallback((semester: Semester) => view.setState({ semester }), [view]);

  return { updateSemester, resetSemester };
}
