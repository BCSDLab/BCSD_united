import type { Semester } from 'api/timetable/entity';
import { TIMETABLE_SEMESTER_COOKIE_KEY } from 'static/url';
import { getSemesterFromQuery } from 'utils/timetable/semester';
import { getCookieDomain, setCookie } from 'utils/ts/cookie';

const SEPARATOR = '-';
const ONE_YEAR_SECONDS = 60 * 60 * 24 * 365;

/** 시간표 로더와 다른 화면이 같은 학기를 읽도록 명시적으로 선택한 학기를 저장한다. */
export function writeSemesterCookie({ year, term }: Semester) {
  setCookie(TIMETABLE_SEMESTER_COOKIE_KEY, `${year}${SEPARATOR}${term}`, {
    maxAge: ONE_YEAR_SECONDS,
    domain: getCookieDomain(),
  });
}

/** 쿠키 원문은 신뢰할 수 없으므로 형식이 어긋나면 null로 취급한다. */
export function parseSemesterCookie(value: string | undefined): Semester | null {
  if (!value) return null;

  const separatorIndex = value.indexOf(SEPARATOR);
  if (separatorIndex < 0) return null;

  return getSemesterFromQuery(value.slice(0, separatorIndex), value.slice(separatorIndex + 1));
}
