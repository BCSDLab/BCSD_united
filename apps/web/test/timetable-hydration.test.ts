import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createElement } from 'react';
import { renderToString } from 'react-dom/server';

import { resolveInitialTimetableSemester } from '../src/utils/timetable/semester';
import { SemesterProvider, useSemester } from '../src/utils/zustand/semester';

const userSemester = { year: 2024, term: '2학기' } as const;
const savedSemester = { year: 2023, term: '여름학기' } as const;

function SemesterLabel() {
  const semester = useSemester();
  return createElement('span', null, `${semester.year}년 ${semester.term}`);
}

test('직접 진입 시 사용자 학기와 저장 선택을 동일한 서버/첫 렌더에 사용한다', () => {
  const now = new Date('2027-01-01T00:00:00Z');
  const user = resolveInitialTimetableSemester(undefined, undefined, null, userSemester, now);
  const saved = resolveInitialTimetableSemester(undefined, undefined, savedSemester, userSemester, now);
  const query = resolveInitialTimetableSemester('2025', '1학기', savedSemester, userSemester, now);

  assert.deepEqual(user, userSemester);
  assert.deepEqual(saved, savedSemester);
  assert.deepEqual(query, { year: 2025, term: '1학기' });
  assert.deepEqual(resolveInitialTimetableSemester('bad', '겨울학기', savedSemester, userSemester, now), savedSemester);
  for (const semester of [user, saved, query]) {
    assert.equal(
      renderToString(
        createElement(SemesterProvider, {
          initialSemester: semester,
          hasExplicitPreference: true,
          children: createElement(SemesterLabel),
        }),
      ),
      `<span>${semester.year}년 ${semester.term}</span>`,
    );
  }
});

test('빈 계정과 비회원은 서버 요청의 KST 시각을 사용하며 1월 경계도 일치한다', () => {
  const beforeKstNewYear = new Date('2026-12-31T14:59:59Z');
  const afterKstNewYear = new Date('2026-12-31T15:00:00Z');
  assert.deepEqual(resolveInitialTimetableSemester(undefined, undefined, null, undefined, beforeKstNewYear), {
    year: 2026,
    term: '2학기',
  });
  const winter = resolveInitialTimetableSemester(undefined, undefined, null, undefined, afterKstNewYear);
  assert.deepEqual(winter, { year: 2026, term: '겨울학기' });
  assert.equal(
    renderToString(
      createElement(SemesterProvider, {
        initialSemester: winter,
        hasExplicitPreference: false,
        children: createElement(SemesterLabel),
      }),
    ),
    '<span>2026년 겨울학기</span>',
  );
});
