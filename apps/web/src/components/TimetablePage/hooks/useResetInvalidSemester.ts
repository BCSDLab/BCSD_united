import { useEffect } from 'react';

import { isSemesterInList } from 'utils/timetable/semester';
import { useSemester, useSemesterAction } from 'utils/zustand/semester';

import useSemesterOptionList from './useSemesterOptionList';

/** 저장된 학기가 목록에서 사라지면 첫 학기로 되돌린다. */
export default function useResetInvalidSemester() {
  const semester = useSemester();
  const { resetSemester } = useSemesterAction();
  const semesterOptionList = useSemesterOptionList();

  // 첫 렌더 뒤에 복구한 레거시 선택도 검사한다. 자동 보정은 시간표 화면의 새 선택으로 저장하지 않는다.
  useEffect(() => {
    if (semesterOptionList.length === 0) return;
    if (isSemesterInList(semesterOptionList, semester)) return;
    resetSemester(semester, semesterOptionList[0].value);
  }, [semesterOptionList, semester, resetSemester]);
}
