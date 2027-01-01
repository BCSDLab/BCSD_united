import { createContext, createElement, useContext, useEffect, useSyncExternalStore, type ReactNode } from 'react';
import { create } from 'zustand';
import { persist } from 'zustand/middleware';

import type { Semester } from 'api/timetable/entity';
import { getRecentSemester, getSemesterFromQuery } from 'utils/timetable/semester';
import { writeSemesterCookie } from 'utils/timetable/semesterCookie';
import { isomorphicLocalStorage } from 'utils/ts/env';

interface State {
  semester: Semester;
}

interface Action {
  action: {
    updateSemester: (semester: State['semester']) => void;
  };
}

const useSemesterStore = create(
  persist<State & Action>(
    (set) => ({
      semester: getRecentSemester(),
      action: {
        updateSemester: (semester) => {
          set(() => ({ semester }));
          writeSemesterCookie(semester);
        },
      },
    }),
    {
      name: 'semester',
      partialize: (state) => ({ semester: state.semester }) as State & Action,
      // 쿠키 도입 전부터 localStorage에만 학기가 있던 사용자도 첫 로드에서 쿠키가 채워지도록 한다.
      onRehydrateStorage: () => (state) => {
        if (state && isomorphicLocalStorage.getItem('semester')) {
          writeSemesterCookie(state.semester);
        }
      },
    },
  ),
);

const InitialSemesterContext = createContext<Semester | null>(null);

function readLegacySemester(): Semester | null {
  const saved = isomorphicLocalStorage.getJSONItem<{ state?: { semester?: Semester } } | null>('semester', null);

  return getSemesterFromQuery(String(saved?.state?.semester?.year), saved?.state?.semester?.term);
}

/** 첫 렌더는 요청별 loader 값으로 고정하고, 마운트 뒤 저장소와 맞춘다. */
export function SemesterProvider({
  initialSemester,
  hasExplicitPreference,
  children,
}: {
  initialSemester: Semester;
  hasExplicitPreference: boolean;
  children?: ReactNode;
}) {
  const { updateSemester } = useSemesterAction();

  useEffect(() => {
    const selected = hasExplicitPreference ? initialSemester : (readLegacySemester() ?? initialSemester);
    const current = useSemesterStore.getState().semester;
    if (current.year !== selected.year || current.term !== selected.term) updateSemester(selected);
  }, [hasExplicitPreference, initialSemester, updateSemester]);

  return createElement(InitialSemesterContext.Provider, { value: initialSemester }, children);
}

const getSemesterSnapshot = () => useSemesterStore.getState().semester;

export const useSemester = () => {
  const initial = useContext(InitialSemesterContext);

  return useSyncExternalStore(
    useSemesterStore.subscribe,
    getSemesterSnapshot,
    () => initial ?? useSemesterStore.getInitialState().semester,
  );
};

export const useSemesterAction = () => useSemesterStore((store) => store.action);
