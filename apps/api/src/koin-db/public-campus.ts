const NOTICE_TTL = 30;
const BANNER_TTL = 30;
const LAND_TTL = 60;

// Only the public notice tabs, not the anonymous, lost-item or mixed-board feeds.
const noticeBoard = /^(?:[4-9]|12|13)$/;
const noticeQuery = /^\?(?:[A-Za-z]{1,7}=[1-9]\d{0,2}&){0,2}[A-Za-z]{1,7}=[1-9]\d{0,2}$/;
const bannerDetail = /^\/banners\/[1-9]\d?$/;
const bannerPlatform = /^\?platform=(?:WEB|ANDROID|IOS)$/;
const landDetail = /^\/lands\/([1-9]\d{0,9})$/;

function noticeList(url: URL): boolean {
  if (!noticeQuery.test(url.search)) return false;
  const params = url.searchParams;
  if (!noticeBoard.test(params.get('boardId') ?? '')) return false;
  const page = params.get('page');
  const limit = params.get('limit');
  // Don't cache duplicate/unknown keys or all the aliases Spring clamps into one page.
  return (
    params.size === 1 + Number(page !== null) + Number(limit !== null) && Number(page) <= 100 && Number(limit) <= 50
  );
}

export function campusTtl(url: URL, _now: Date): number {
  const { pathname, search } = url;
  if (pathname === '/articles') return noticeList(url) ? NOTICE_TTL : 0;
  if (pathname === '/banner-categories') return search === '' ? BANNER_TTL : 0;
  // Unknown category IDs also return a 200 empty list, so bound the admitted key space.
  if (bannerDetail.test(pathname)) return bannerPlatform.test(search) ? BANNER_TTL : 0;
  // LandRepository does not filter deleted rows. Only detail includes the deletion flag.
  const land = landDetail.exec(pathname);
  return land && Number(land[1]) <= 2_147_483_647 && search === '' ? LAND_TTL : 0;
}

// Applied to the Java payload before storing a land detail. Never filter/rewrite the response.
export function campusCacheBodyAllowed(path: string, body: unknown): boolean {
  const land = landDetail.exec(path);
  if (!land) return true;
  return (
    typeof body === 'object' &&
    body !== null &&
    'is_deleted' in body &&
    body.is_deleted === false &&
    'id' in body &&
    body.id === Number(land[1])
  );
}
