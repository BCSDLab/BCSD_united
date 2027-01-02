import type { DiningType } from 'api/dinings/entity';
import type { StringKey } from 'static/messages/keys';

export const DINING_MEAL_KEYS = {
  BREAKFAST: 'dining__enum__meal_breakfast__value',
  LUNCH: 'dining__enum__meal_lunch__value',
  DINNER: 'dining__enum__meal_dinner__value',
} as const satisfies Record<DiningType, StringKey>;

export const DINING_WEEKDAY_SHORT_KEYS = [
  'dining__main__weekday_sun_short__label',
  'dining__main__weekday_mon_short__label',
  'dining__main__weekday_tue_short__label',
  'dining__main__weekday_wed_short__label',
  'dining__main__weekday_thu_short__label',
  'dining__main__weekday_fri_short__label',
  'dining__main__weekday_sat_short__label',
] as const satisfies readonly StringKey[];

export const DINING_WEEKDAY_FULL_KEYS = [
  'dining__main__weekday_sun_full__label',
  'dining__main__weekday_mon_full__label',
  'dining__main__weekday_tue_full__label',
  'dining__main__weekday_wed_full__label',
  'dining__main__weekday_thu_full__label',
  'dining__main__weekday_fri_full__label',
  'dining__main__weekday_sat_full__label',
] as const satisfies readonly StringKey[];
