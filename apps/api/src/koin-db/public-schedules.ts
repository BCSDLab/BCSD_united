const CATALOG_TTL = 300;
const TRANSIT_TTL = 60;
const DAY_MS = 86_400_000;
const KST_OFFSET_MS = 9 * 3_600_000;
const EXPRESS_REFRESH_MS = 30 * 60_000;

const legacySemester = /^20\d{2}(?:[12]|-여름|-겨울)$/;
const year = /^20\d{2}$/;
const term = /^(?:1학기|2학기|여름학기|겨울학기)$/;
const station = /^(?:KOREATECH|TERMINAL|STATION)$/i;
const shuttleTimetable = /^\/bus\/timetable\/shuttle\/[a-f0-9]{24}$/;

// 시외버스 Redis 시간표는 Java가 매일 00:30 KST에 갱신한다.
function expressTtl(now: Date): number {
  const elapsed = (now.getTime() + KST_OFFSET_MS - EXPRESS_REFRESH_MS) % DAY_MS;
  return Math.min(TRANSIT_TTL, Math.floor((DAY_MS - elapsed) / 1000));
}

function journeyTtl(query: URLSearchParams, now: Date, legacySearch: boolean): number {
  if (query.size !== (legacySearch ? 4 : 5)) return 0;
  const depart = query.get('depart') ?? '';
  const arrival = query.get('arrival') ?? '';
  if (!station.test(depart) || !station.test(arrival) || depart.toUpperCase() === arrival.toUpperCase()) return 0;
  if (!legacySearch && !/^(?:ALL|CITY|SHUTTLE|EXPRESS)$/.test(query.get('bus_type') ?? '')) return 0;
  if (!/^(?:[01]\d|2[0-3]):[0-5]\d$/.test(query.get('time') ?? '')) return 0;

  const date = query.get('date') ?? '';
  if (!/^20\d{2}-\d{2}-\d{2}$/.test(date)) return 0;
  const day = Date.parse(date);
  const kstNow = now.getTime() + KST_OFFSET_MS;
  const today = kstNow - (kstNow % DAY_MS);
  // /route는 요청 날짜·시각 기준 주간 시간표다. /search의 시외버스 부분은 날짜와 무관하게 현재 Redis를 읽는다.
  if (!(day >= today && day < today + (legacySearch ? 1 : 7) * DAY_MS)) return 0;
  if (!new Date(day).toISOString().startsWith(date)) return 0;
  const untilDayEnds = Math.floor((day + DAY_MS - kstNow) / 1000);
  return Math.min(legacySearch ? expressTtl(now) : TRANSIT_TTL, untilDayEnds);
}

export function schedulesTtl(url: URL, now: Date): number {
  const { pathname, search } = url;
  if (!search) {
    if (pathname === '/semesters' || pathname === '/v3/semesters' || pathname === '/bus/courses') return CATALOG_TTL;
    if (pathname === '/bus/courses/shuttle' || shuttleTimetable.test(pathname)) return TRANSIT_TTL;
    return 0;
  }
  // 원본 URL을 키로 쓰므로 빈 구분자·과도한 인코딩으로 키가 늘어나는 경우는 저장하지 않는다.
  if (search.length > 192 || search.startsWith('?&') || search.endsWith('&') || search.includes('&&')) return 0;
  const query = url.searchParams;
  switch (pathname) {
    case '/lectures':
      return query.size === 1 && legacySemester.test(query.get('semester_date') ?? '') ? CATALOG_TTL : 0;
    case '/v3/lectures':
    case '/course/registration/search': {
      // 수강신청 검색은 학년·학기가 모두 맞아야 학기로 필터링한다. 전체 검색과 자유 입력은 Java에 둔다.
      const termKey = pathname === '/v3/lectures' ? 'term' : 'semester';
      return query.size === 2 && year.test(query.get('year') ?? '') && term.test(query.get(termKey) ?? '')
        ? CATALOG_TTL
        : 0;
    }
    case '/bus/timetable/v2': {
      if (query.size !== 3 || !/^(?:to|from)$/.test(query.get('direction') ?? '')) return 0;
      // 학교버스는 /bus/courses가 반환하는 조합, 시외버스는 웹의 정규 지역 값만 허용한다.
      const region = query.get('region');
      switch (query.get('bus_type')) {
        case 'shuttle':
          return region === '천안' || region === '청주' ? TRANSIT_TTL : 0;
        case 'commuting':
          return /^(?:천안|청주|서울|대전|세종)$/.test(region ?? '') ? TRANSIT_TTL : 0;
        case 'express':
          return region === '천안' ? expressTtl(now) : 0;
        default:
          return 0;
      }
    }
    case '/bus/search':
    case '/bus/route':
      return journeyTtl(query, now, pathname === '/bus/search');
    default:
      // 긴급 공지·실시간·기존 Worker 소유 경로, 개인 학기·시간표·예비수강신청은 대상이 아니다.
      return 0;
  }
}
