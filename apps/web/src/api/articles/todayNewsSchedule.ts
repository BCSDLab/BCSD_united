import { kstTimeOn } from 'utils/ts/calendar';

/** Check the cached edition after the evening run, once more for a long queue, and at KST midnight. */
export function nextNewsRefreshMs(now: Date): number {
  const first = kstTimeOn(now, 18, 31).getTime();
  if (now.getTime() < first) return first - now.getTime();
  const late = kstTimeOn(now, 19, 0).getTime();

  return (now.getTime() < late ? late : kstTimeOn(now, 24, 0).getTime()) - now.getTime();
}
