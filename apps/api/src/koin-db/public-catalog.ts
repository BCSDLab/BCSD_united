const categories: Record<string, true> = {
  CONTEST: true,
  EXTERNAL_ACTIVITY: true,
  STUDY: true,
  PROJECT: true,
  OTHER: true,
};
const statuses = ['ALL', 'RECRUITING', 'CLOSED'];
const meetingTypes = ['ONLINE', 'OFFLINE', 'MIXED'];
const dayMs = 86_400_000;
const kstOffsetMs = 9 * 3_600_000;

function untilMidnight(now: Date, maxSeconds: number): number {
  const remainingMs = dayMs - ((now.getTime() + kstOffsetMs) % dayMs);
  return Math.min(maxSeconds, Math.floor(remainingMs / 1000));
}

function positiveInt(value: string, max = 2_147_483_647): boolean {
  return /^[1-9][0-9]{0,9}$/.test(value) && Number(value) <= max;
}

function recruitmentQuery(url: URL): boolean {
  if (!url.search) return true;
  // Only bounded browse filters; never store free-text search terms in shared cache keys.
  if (url.search.length > 256 || /[?&](?:&|$)/.test(url.search)) return false;
  const keys = new Set<string>();
  const selected = new Set<string>();
  for (const [key, value] of url.searchParams) {
    if (key === 'categories') {
      // Spring accepts a single comma-delimited value or repeated single-category parameters.
      if (value.includes(',') && url.searchParams.getAll(key).length !== 1) return false;
      for (const category of value.split(',')) {
        if (!Object.hasOwn(categories, category) || selected.has(category)) return false;
        selected.add(category);
      }
      continue;
    }
    if (keys.has(key)) return false;
    keys.add(key);
    switch (key) {
      case 'status':
        if (!statuses.includes(value)) return false;
        break;
      case 'meetingType':
        if (!meetingTypes.includes(value)) return false;
        break;
      case 'sort':
        if (value !== 'LATEST_DESC' && value !== 'DEADLINE_ASC') return false;
        break;
      case 'page':
        if (!positiveInt(value, 100)) return false;
        break;
      case 'limit':
        if (!positiveInt(value, 50)) return false;
        break;
      default:
        return false;
    }
  }
  return true;
}

export function catalogTtl(url: URL, now: Date): number {
  const path = url.pathname;
  if (path === '/team-recruitments') {
    return recruitmentQuery(url) ? untilMidnight(now, 30) : 0; // D-day uses Asia/Seoul.
  }
  if (url.search) return 0;
  switch (path) {
    case '/shops/categories':
    case '/shops/reviews/reports/categories':
    case '/clubs/categories':
      return 300;
    case '/shops/events':
    case '/shops/events/count':
      return untilMidnight(now, 60);
  }

  if (path.startsWith('/clubs/')) {
    // Club detail counts a hit. Club lists, recruitment and event lists carry viewer state.
    const parts = path.split('/');
    return parts.length === 4 && parts[3] === 'qna' && positiveInt(parts[2]) ? 30 : 0;
  }
  if (!path.startsWith('/shops/')) return 0;
  // Shop list/count expose live opening status; full details include payment account numbers.
  const parts = path.split('/');
  if (!positiveInt(parts[2])) return 0;
  if (parts.length === 4) {
    switch (parts[3]) {
      case 'summary':
        return 60;
      case 'menus':
        return 60;
      case 'events':
        return untilMidnight(now, 60);
    }
  } else if (parts.length === 5) {
    if (parts[3] === 'menus' && (parts[4] === 'categories' || positiveInt(parts[4]))) return 60;
    if (parts[3] === 'reviews' && positiveInt(parts[4])) return 30;
  }
  return 0;
}

const menuDetail = /^\/shops\/([1-9]\d{0,9})\/menus\/([1-9]\d{0,9})$/;

// Java finds a menu by its ID alone, so any shop ID in the path returns it. Store it only under its own shop.
export function catalogCacheBodyAllowed(path: string, body: unknown): boolean {
  const menu = menuDetail.exec(path);
  if (!menu) return true;
  return (
    typeof body === 'object' &&
    body !== null &&
    'id' in body &&
    body.id === Number(menu[2]) &&
    'shop_id' in body &&
    body.shop_id === Number(menu[1])
  );
}
