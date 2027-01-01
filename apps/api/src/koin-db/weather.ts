import {
  fetchWeatherForecast,
  forecastKey,
  forecastRequest,
  validForecastSnapshot,
} from '@api/domains/transport/weather';
import type { Bindings } from '@api/runtime';

const key = 'koin:weather:v1';
const hourMs = 3_600_000;

/** Requires the OPEN_API_KEY_PUBLIC secret and the existing BATCH_KV binding. */
export async function syncWeather(env: Bindings, scheduledTime: number): Promise<void> {
  if (!env.BATCH_KV || !env.OPEN_API_KEY_PUBLIC || Math.floor(scheduledTime / 60_000) % 60 !== 0) return;
  const fetchedAt = Math.floor(scheduledTime / hourMs) * hourMs;
  const forecasts = await fetchWeatherForecast(env, fetchedAt);
  if (!validForecastSnapshot(forecasts, forecastRequest(fetchedAt).forecast))
    throw new Error('Incomplete KMA forecast');
  await env.BATCH_KV.put(key, JSON.stringify({ fetchedAt, forecasts }), { expirationTtl: 86_400 });
}

/** Null delegates to Java; KV is never used to answer a previous or upcoming KST hour. */
export async function readWeather(env: Bindings, now: number): Promise<Response | null> {
  if (!env.BATCH_KV || !env.OPEN_API_KEY_PUBLIC || !Number.isSafeInteger(now)) return null;
  try {
    const snapshot: unknown = await env.BATCH_KV.get(key, 'json');
    if (typeof snapshot !== 'object' || snapshot === null || Array.isArray(snapshot)) return null;
    const { fetchedAt, forecasts } = snapshot as Record<string, unknown>;
    if (
      typeof fetchedAt !== 'number' ||
      !Number.isSafeInteger(fetchedAt) ||
      fetchedAt !== Math.floor(now / hourMs) * hourMs ||
      now < fetchedAt
    )
      return null;
    const start = forecastRequest(fetchedAt).forecast;
    if (!validForecastSnapshot(forecasts, start)) return null;
    const current = forecastKey(start);
    return Response.json(forecasts[current]);
  } catch {
    return null;
  }
}
