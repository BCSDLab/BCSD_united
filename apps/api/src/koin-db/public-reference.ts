const DIRECTORY_TTL = 300;
const VERSION_TTL = 30;
const WEATHER_TTL = 60;
const HOUR_MS = 3_600_000;

const departmentNumber = /^\?dept_num=(?:20|35|36|40|51|61|72|74|80|85|N(?:\/|%2F)A)$/;
const cohort = /^\?student_year=[0-9]{4}$/;
const contacts = /^\/department-contacts(?:\/(?:ACADEMIC|STUDENT_SUPPORT|EMPLOYMENT|INTERNATIONAL|FACILITY|OTHER))?$/;
const version =
  /^\/versions?\/(?:android|ios|android_owner|timetable|express_bus_timetable|shuttle_bus_timetable|city_bus_timetable)$/;

export function referenceTtl(url: URL, now: Date): number {
  const { pathname, search } = url;
  if (pathname === '/dept') return departmentNumber.test(search) ? DIRECTORY_TTL : 0;
  if (pathname === '/depts/major') return search === '' || cohort.test(search) ? DIRECTORY_TTL : 0;
  if (contacts.test(pathname)) {
    // Only cache directory listings, never a caller's free-text search.
    return search === '' || search === '?keyword=' ? DIRECTORY_TTL : 0;
  }
  if (search !== '') return 0;
  // Admin edits change the active version (including update messages) immediately at origin.
  if (version.test(pathname)) return VERSION_TTL;
  if (pathname === '/weather') {
    // Java reads the forecast for this KST hour; KST and UTC hour boundaries coincide.
    const untilNextHour = HOUR_MS - (now.getTime() % HOUR_MS);
    return Math.min(WEATHER_TTL, Math.floor(untilNextHour / 1000));
  }
  return 0;
}
