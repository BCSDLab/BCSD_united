import assert from 'node:assert/strict';
import { test } from 'node:test';
import { forecastKey, forecastRequest, weatherCondition } from '@api/domains/transport/weather';
import gateway from '@api/koin-db/gateway';
import { readWeather, syncWeather } from '@api/koin-db/weather';
import type { Bindings } from '@api/runtime';

const scheduledTime = Date.parse('2024-01-14T15:00:00Z'); // 2024-01-15 00:00 KST
const key = 'koin:weather:v1';

function forecastItems(at: number, hours = 24) {
  const start = forecastRequest(at).forecast.getTime();
  return Array.from({ length: hours }, (_, hour) => {
    const dateTime = forecastKey(new Date(start + hour * 3_600_000));
    return ['TMP', 'SKY', 'PTY'].map((category, index) => ({
      fcstDate: dateTime.slice(0, 8),
      fcstTime: dateTime.slice(8),
      category,
      fcstValue: ['-2', '1', '0'][index]!,
    }));
  }).flat();
}

function kma(items: { fcstDate: string; fcstTime: string; category: string; fcstValue: string }[]) {
  return Response.json({
    response: { header: { resultCode: '00', resultMsg: 'NORMAL_SERVICE' }, body: { items: { item: items } } },
  });
}

function fixture() {
  let stored: string | undefined;
  const puts: { key: string; options: unknown }[] = [];
  const kv = {
    async put(name: string, value: string, options: unknown) {
      puts.push({ key: name, options });
      stored = value;
    },
    async get(name: string, kind: string) {
      assert.equal(name, key);
      assert.equal(kind, 'json');
      return stored === undefined ? null : JSON.parse(stored);
    },
  } as unknown as KVNamespace;
  return {
    env: { BATCH_KV: kv, OPEN_API_KEY_PUBLIC: 'test-key' } as Bindings,
    puts,
    get stored() {
      return stored;
    },
    set stored(value: string | undefined) {
      stored = value;
    },
  };
}

test('scheduled top-of-hour KST snapshot contains 24 hours and serves only that hour', async (t) => {
  const state = fixture();
  const fetch = t.mock.method(globalThis, 'fetch', async (url: string | URL | Request, init?: RequestInit) => {
    const request = new URL(String(url));
    assert.equal(request.searchParams.get('base_date'), '20240114');
    assert.equal(request.searchParams.get('base_time'), '2300');
    assert.equal(request.searchParams.get('serviceKey'), 'test-key');
    assert.equal(init?.redirect, 'manual');
    assert.ok(init?.signal instanceof AbortSignal);
    return kma(forecastItems(scheduledTime));
  });
  await syncWeather(state.env, scheduledTime);
  assert.equal(fetch.mock.callCount(), 1);
  assert.deepEqual(state.puts, [{ key, options: { expirationTtl: 86_400 } }]);
  const snapshot = JSON.parse(state.stored!);
  assert.equal(snapshot.fetchedAt, scheduledTime);
  assert.equal(Object.keys(snapshot.forecasts).length, 24);
  assert.ok(snapshot.forecasts['202401152300']);
  assert.equal(snapshot.forecasts['202401160000'], undefined);
  const response = await readWeather(state.env, scheduledTime + 59 * 60_000);
  assert.equal(response?.status, 200);
  assert.deepEqual(await response?.json(), weatherCondition(-2, '1', '0'));
  assert.equal(await readWeather(state.env, scheduledTime + 3_600_000), null);
  assert.equal(await readWeather(state.env, scheduledTime - 1), null);
});

test('only authorized scheduled hourly runs update KV; fetch failure and incomplete updates preserve the last good snapshot', async (t) => {
  const state = fixture();
  const fetch = t.mock.method(globalThis, 'fetch', async () => kma(forecastItems(scheduledTime)));
  await syncWeather(state.env, scheduledTime + 60_000);
  await syncWeather({ BATCH_KV: state.env.BATCH_KV } as Bindings, scheduledTime);
  await syncWeather({ OPEN_API_KEY_PUBLIC: 'test-key' } as Bindings, scheduledTime);
  assert.equal(fetch.mock.callCount(), 0);
  await syncWeather(state.env, scheduledTime + 31_123);
  assert.equal(state.puts.length, 1);
  fetch.mock.mockImplementationOnce(async () => {
    throw new Error('secret request URL');
  });
  await assert.rejects(
    syncWeather(state.env, scheduledTime + 3_600_000),
    (error: Error) => !error.message.includes('secret'),
  );
  fetch.mock.mockImplementationOnce(async () => kma(forecastItems(scheduledTime + 3_600_000, 23)));
  await assert.rejects(syncWeather(state.env, scheduledTime + 3_600_000), /Incomplete KMA/);
  assert.equal(state.puts.length, 1);
  assert.deepEqual(await (await readWeather(state.env, scheduledTime + 1000))?.json(), weatherCondition(-2, '1', '0'));
  assert.equal(await readWeather(state.env, scheduledTime + 3_600_000), null);
});

test('only an anonymous plain weather request can use the current-hour KV forecast', async (t) => {
  const state = fixture();
  state.env.ENVIRONMENT = 'production';
  state.env.KOIN_DB_BRIDGE_TOKEN = 'x'.repeat(32);
  t.mock.method(Date, 'now', () => scheduledTime + 30_000);
  const fetch = t.mock.method(globalThis, 'fetch', async () => kma(forecastItems(scheduledTime)));
  await syncWeather(state.env, scheduledTime);
  fetch.mock.mockImplementation(async () => Response.json({ source: 'java' }));
  const get = (query: string, headers?: Record<string, string>) =>
    gateway.request(`https://api.koreatech.in/weather${query}`, { headers }, state.env);
  const hit = await get('');
  assert.equal(hit.headers.get('X-Koin-Backend'), 'workers');
  assert.deepEqual(await hit.json(), weatherCondition(-2, '1', '0'));
  for (const response of [
    await get('?time=1'),
    await get('', { Authorization: 'Bearer user' }),
    await get('', { Cookie: 'user=session' }),
  ]) {
    assert.equal(response.headers.get('X-Koin-Backend'), 'aws');
    assert.deepEqual(await response.json(), { source: 'java' });
  }
});

test('NO_DATA falls back to the previous KMA base time without changing forecast hour', async (t) => {
  const state = fixture();
  const baseTimes: string[] = [];
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    baseTimes.push(new URL(String(url)).searchParams.get('base_time')!);
    if (baseTimes.length === 1)
      return Response.json({
        response: { header: { resultCode: '03', resultMsg: 'NO_DATA' }, body: { items: { item: [] } } },
      });
    return kma(forecastItems(scheduledTime));
  });
  await syncWeather(state.env, scheduledTime);
  assert.deepEqual(baseTimes, ['2300', '2000']);
  assert.deepEqual(await (await readWeather(state.env, scheduledTime))?.json(), weatherCondition(-2, '1', '0'));
});

test('plain NO_DATA permits one previous forecast, but a 5xx payload is not a successful result', async (t) => {
  const state = fixture();
  const read = t.mock.method(globalThis, 'fetch', async () => new Response('NO_DATA'));
  read.mock.mockImplementationOnce(async () => new Response('NO_DATA'));
  read.mock.mockImplementationOnce(async () => kma(forecastItems(scheduledTime)), 1);
  await syncWeather(state.env, scheduledTime);
  const good = state.stored;
  assert.ok(good);
  read.mock.mockImplementation(
    async () => new Response(await kma(forecastItems(scheduledTime)).text(), { status: 503 }),
  );
  await assert.rejects(syncWeather(state.env, scheduledTime));
  assert.equal(state.stored, good);
  assert.equal(state.puts.length, 1);
});

test('429 and KMA rate-limit body retry with bounded backoff, without using previous base time', async (t) => {
  const state = fixture();
  const baseTimes: string[] = [];
  const delays: number[] = [];
  t.mock.method(globalThis, 'setTimeout', ((callback: () => void, delay: number) => {
    delays.push(delay);
    queueMicrotask(callback);
    return {} as NodeJS.Timeout;
  }) as typeof setTimeout);
  t.mock.method(globalThis, 'fetch', async (url: string | URL | Request) => {
    baseTimes.push(new URL(String(url)).searchParams.get('base_time')!);
    if (baseTimes.length === 1) return new Response('', { status: 429 });
    if (baseTimes.length === 2) return new Response('<message>API RATE LIMIT EXCEEDED</message>', { status: 503 });
    if (baseTimes.length === 3) return new Response('LIMITED_NUMBER_OF_SERVICE_REQUESTS_PER_SECOND_EXCEEDS_ERROR');
    return kma(forecastItems(scheduledTime));
  });
  await syncWeather(state.env, scheduledTime);
  assert.deepEqual(baseTimes, ['2300', '2300', '2300', '2300']);
  assert.deepEqual(delays, [5000, 5000, 5000]);
  assert.equal(state.puts.length, 1);
});

test('malformed, stale and wrong-hour KV never replaces the Java weather response', async () => {
  const state = fixture();
  const start = forecastRequest(scheduledTime).forecast.getTime();
  const forecasts = Object.fromEntries(
    Array.from({ length: 24 }, (_, hour) => [
      forecastKey(new Date(start + hour * 3_600_000)),
      weatherCondition(-2, '1', '0'),
    ]),
  );
  const snapshot = { fetchedAt: scheduledTime, forecasts };
  for (const stored of [
    undefined,
    '{broken',
    JSON.stringify({ ...snapshot, fetchedAt: scheduledTime - 3_600_000 }),
    JSON.stringify({ ...snapshot, fetchedAt: scheduledTime + 3_600_000 }),
    JSON.stringify({ ...snapshot, forecasts: { ...forecasts, '202401150000': { temperature: 'bad' } } }),
    JSON.stringify({ ...snapshot, forecasts: { ...forecasts, '202401150100': { temperature: -2 } } }),
    JSON.stringify({ ...snapshot, forecasts: { ...forecasts, '202401150000': null } }),
  ]) {
    state.stored = stored;
    assert.equal(await readWeather(state.env, scheduledTime + 1000), null);
  }
  state.stored = JSON.stringify(snapshot);
  assert.equal(await readWeather({ BATCH_KV: state.env.BATCH_KV } as Bindings, scheduledTime), null);
  assert.equal(await readWeather({ OPEN_API_KEY_PUBLIC: 'test-key' } as Bindings, scheduledTime), null);
  assert.deepEqual(await (await readWeather(state.env, scheduledTime))?.json(), weatherCondition(-2, '1', '0'));
});

test('redirects, invalid KMA JSON and oversized payloads never publish a snapshot', async (t) => {
  const state = fixture();
  const fetch = t.mock.method(globalThis, 'fetch', async () => new Response(null, { status: 302 }));
  await assert.rejects(syncWeather(state.env, scheduledTime));
  fetch.mock.mockImplementationOnce(async () => new Response('{broken'));
  await assert.rejects(syncWeather(state.env, scheduledTime));
  fetch.mock.mockImplementationOnce(async () => new Response('x', { headers: { 'content-length': '1048577' } }));
  await assert.rejects(syncWeather(state.env, scheduledTime));
  assert.equal(state.puts.length, 0);
  assert.equal(await readWeather(state.env, scheduledTime), null);
});
