import { ApiError } from '@api/errors';
import type { Database } from '@api/db/client';
import type { Bindings } from '@api/runtime';
import { kst } from '@api/domains/transport/algorithms';
import { cacheRead, cacheWrite } from '@api/domains/transport/store';

const skyConditions: Record<string, number> = { '1': 1, '3': 2, '4': 3 };
const precipitationConditions: Record<string, number> = { '1': 4, '2': 5, '3': 6, '4': 7 };
const names = ['맑음', '구름많음', '흐림', '비', '비/눈', '눈', '소나기'];
const icons = [
  'sun-03',
  'sun-cloud-02',
  'cloud',
  'cloud-angled-rain',
  'cloud-hail',
  'cloud-mid-snow',
  'cloud-rain-wind',
];
export interface Weather {
  temperature: number;
  weather: string;
  weather_id: number;
  weather_icon_url: string;
}
export function forecastRequest(now: number) {
  const forecast = kst(now);
  forecast.setUTCMinutes(0, 0, 0);
  const available = kst(now - 600000);
  let hour = [2, 5, 8, 11, 14, 17, 20, 23].filter((h) => h <= available.getUTCHours()).pop();
  if (hour === undefined) {
    available.setUTCDate(available.getUTCDate() - 1);
    hour = 23;
  }
  available.setUTCHours(hour, 0, 0, 0);
  return { base: available, forecast };
}
export function forecastKey(value: Date) {
  return value.toISOString().replace(/[-:T]/g, '').slice(0, 12);
}
export function weatherCondition(temperature: number, sky: string, precipitation: string): Weather {
  const id = precipitation !== '0' ? (precipitationConditions[precipitation] ?? 4) : (skyConditions[sky] ?? 3);
  return {
    temperature,
    weather: names[id - 1]!,
    weather_id: id,
    weather_icon_url: `https://static.koreatech.in/upload/WEATHER/${icons[id - 1]}.webp`,
  };
}
class WeatherFailure extends ApiError {
  constructor(
    readonly detail: string,
    readonly rateLimit = false,
  ) {
    super(500, 'EXTERNAL_API_ERROR', '기상청 단기예보 API 응답이 정상적이지 않습니다.');
  }
}
interface ForecastItem {
  fcstDate: string;
  fcstTime: string;
  category: string;
  fcstValue: string;
}
export function mapForecast(items: ForecastItem[], start: Date): Record<string, Weather> {
  const startKey = forecastKey(start);
  const endKey = forecastKey(new Date(start.getTime() + 86400000));
  const groups = new Map<string, Record<string, string>>();
  for (const item of items) {
    const key = item.fcstDate + item.fcstTime;
    if (key < startKey || key >= endKey) continue;
    const group = groups.get(key) ?? {};
    group[item.category] = item.fcstValue;
    groups.set(key, group);
  }
  if (!groups.has(startKey)) throw new WeatherFailure(`forecastDateTime: ${startKey}`);
  const result: Record<string, Weather> = {};
  for (const [key, g] of groups) {
    for (const category of ['TMP', 'SKY', 'PTY'])
      if (!g[category]?.trim()) throw new WeatherFailure(`missing category: ${category}`);
    if (!/^[+-]?\d+$/.test(g.TMP!) || !Number.isSafeInteger(Number(g.TMP)))
      throw new WeatherFailure('invalid category: TMP');
    result[key] = weatherCondition(Number(g.TMP), g.SKY!, g.PTY!);
  }
  return result;
}
/** Checks the entire rolling 24-hour snapshot, including every response field consumed by KOIN clients. */
export function validForecastSnapshot(value: unknown, start: Date): value is Record<string, Weather> {
  if (typeof value !== 'object' || value === null || Array.isArray(value) || Object.keys(value).length !== 24)
    return false;
  const forecasts = value as Record<string, unknown>;
  for (let offset = 0; offset < 24; offset++) {
    const key = forecastKey(new Date(start.getTime() + offset * 3_600_000));
    const weather = forecasts[key];
    if (typeof weather !== 'object' || weather === null || Array.isArray(weather) || Object.keys(weather).length !== 4)
      return false;
    const entry = weather as Record<string, unknown>;
    const id = entry.weather_id;
    if (
      !Number.isSafeInteger(entry.temperature) ||
      typeof id !== 'number' ||
      !Number.isInteger(id) ||
      id < 1 ||
      id > 7 ||
      entry.weather !== names[id - 1] ||
      entry.weather_icon_url !== `https://static.koreatech.in/upload/WEATHER/${icons[id - 1]}.webp`
    )
      return false;
  }
  return true;
}

async function fetchForecast(env: Bindings, base: Date, forecast: Date) {
  if (!env.OPEN_API_KEY_PUBLIC) throw new ApiError(503, 'CONFIGURATION_ERROR', 'OPEN_API_KEY_PUBLIC is required.');
  const key = forecastKey(base);
  const url = new URL('https://apis.data.go.kr/1360000/VilageFcstInfoService_2.0/getVilageFcst');
  url.search = new URLSearchParams({
    serviceKey: env.OPEN_API_KEY_PUBLIC,
    numOfRows: '1000',
    pageNo: '1',
    dataType: 'JSON',
    base_date: key.slice(0, 8),
    base_time: key.slice(8),
    nx: '66',
    ny: '109',
  }).toString();
  let response: Response;
  try {
    response = await fetch(url, {
      headers: { Accept: '*/*' },
      redirect: 'manual',
      signal: AbortSignal.timeout(8_000),
    });
  } catch {
    // A network error may contain the key-bearing request URL. Never include its message/cause.
    throw new WeatherFailure('network error');
  }
  if (
    response.status === 429 ||
    (response.status >= 300 && response.status < 400) ||
    response.redirected ||
    Number(response.headers.get('content-length')) > 1_048_576
  ) {
    await response.body?.cancel();
    if (response.status === 429) throw new WeatherFailure('rate limit', true);
    throw new WeatherFailure('invalid KMA response');
  }
  let text = '';
  try {
    const reader = response.body?.getReader();
    if (!reader) throw new WeatherFailure('response body is empty');
    const decoder = new TextDecoder();
    let bytes = 0;
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > 1_048_576) {
        await reader.cancel();
        throw new WeatherFailure('response too large');
      }
      text += decoder.decode(value, { stream: true });
    }
    text += decoder.decode();
  } catch {
    throw new WeatherFailure('response read error');
  }
  if (/API RATE LIMIT EXCEEDED|LIMITED_NUMBER_OF_SERVICE_REQUESTS_PER_SECOND_EXCEEDS_ERROR/i.test(text))
    throw new WeatherFailure('rate limit', true);
  if (!response.ok) throw new WeatherFailure('KMA HTTP error');
  if (!text.trim()) throw new WeatherFailure('response body is empty');
  if (text.trim() === 'NO_DATA') throw new WeatherFailure('NO_DATA');
  if (!text.trim().startsWith('{')) throw new WeatherFailure('non JSON response');
  let data: {
    response?: { header?: { resultCode: string; resultMsg: string }; body?: { items?: { item?: ForecastItem[] } } };
  };
  try {
    data = JSON.parse(text);
  } catch {
    throw new WeatherFailure('invalid JSON response');
  }
  const result = data?.response;
  if (!result?.header || !Array.isArray(result.body?.items?.item)) throw new WeatherFailure('response body is empty');
  if (!['00', '0'].includes(result.header.resultCode)) {
    if (/NO_DATA/.test(result.header.resultMsg ?? '')) throw new WeatherFailure('NO_DATA');
    throw new WeatherFailure('API result error');
  }
  return mapForecast(result.body.items.item, forecast);
}
/**
 * 기상청이 아직 해당 발표 시각 자료를 내지 않았으면(NO_DATA 등) 세 시간 전 발표분으로 한 번 물러난다.
 * 정기 갱신은 호출 제한 시 5초 간격으로 최대 여섯 번, 요청 시 빈 캐시 갱신은 한 번만 시도한다.
 */
export async function fetchWeatherForecast(
  env: Bindings,
  now: number,
  maxAttempts = 6,
): Promise<Record<string, Weather>> {
  const request = forecastRequest(now);
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    try {
      let map;
      try {
        map = await fetchForecast(env, request.base, request.forecast);
      } catch (error) {
        if (
          !(error instanceof WeatherFailure) ||
          error.rateLimit ||
          !/NO_DATA|response body is empty|forecastDateTime/.test(error.detail)
        )
          throw error;
        map = await fetchForecast(env, new Date(request.base.getTime() - 10800000), request.forecast);
      }
      return map;
    } catch (error) {
      if (!(error instanceof WeatherFailure) || !error.rateLimit || attempt === maxAttempts - 1) throw error;
      const { promise, resolve } = Promise.withResolvers<void>();
      setTimeout(resolve, 5000);
      await promise;
    }
  }
  throw new WeatherFailure('forecast unavailable');
}
export async function refreshWeather(db: Database, env: Bindings, now: number, maxAttempts = 6) {
  const map = await fetchWeatherForecast(env, now, maxAttempts);
  await cacheWrite(db, 'Weather:byeongcheon', map, 86400000, now);
}
export async function getWeather(db: Database, env: Bindings, now = Date.now()) {
  const hour = kst(now);
  hour.setUTCMinutes(0, 0, 0);
  let hourly = await cacheRead<Record<string, Weather>>(db, 'Weather:byeongcheon', now);
  if (!hourly?.[forecastKey(hour)]) {
    if (!env.OPEN_API_KEY_PUBLIC) throw new ApiError(503, 'CONFIGURATION_ERROR', 'OPEN_API_KEY_PUBLIC is required.');
    await refreshWeather(db, env, now, 1);
    hourly = await cacheRead<Record<string, Weather>>(db, 'Weather:byeongcheon', now);
  }
  const result = hourly?.[forecastKey(hour)];
  if (!result) throw new WeatherFailure('weather cache is empty');
  return result;
}
