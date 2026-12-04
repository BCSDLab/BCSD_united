import { fetchOrigin } from '@api/koin-db/origin';
import type { Bindings } from '@api/runtime';

const key = 'koin:depts:v1';
const maxAgeSeconds = 3600;

export async function syncDepartments(env: Bindings, scheduledTime: number): Promise<void> {
  if (Math.floor(scheduledTime / 60_000) % 15 !== 0) return;
  if (!env.BATCH_KV) throw new Error('Missing department snapshot KV');
  // fetchOrigin이 환경별 Java 원본으로 직접 보내므로 nginx 전환 뒤에도 Worker로 되돌아오지 않는다.
  const response = await fetchOrigin(new Request('https://api.koreatech.in/depts', { cache: 'no-store' }), env);
  if (response.status !== 200) throw new Error(`Department origin returned ${response.status}`);
  const body = await response.text();
  const rows: unknown = JSON.parse(body);
  if (
    !Array.isArray(rows) ||
    !rows.every(
      (row) =>
        row &&
        typeof row.name === 'string' &&
        typeof row.curriculum_link === 'string' &&
        Array.isArray(row.dept_nums) &&
        row.dept_nums.every((num: unknown) => typeof num === 'string'),
    )
  ) {
    throw new Error('Invalid department list from origin');
  }
  await env.BATCH_KV.put(key, body, { expirationTtl: maxAgeSeconds, metadata: { fetchedAt: scheduledTime } });
}

export async function readDepartments(env: Bindings): Promise<Response | null> {
  if (!env.BATCH_KV) return null;
  try {
    const { value, metadata } = await env.BATCH_KV.getWithMetadata<{ fetchedAt: number }>(key);
    const age = Date.now() - (metadata?.fetchedAt ?? NaN);
    if (value !== null && age >= 0 && age < maxAgeSeconds * 1000) {
      return new Response(value, { headers: { 'Content-Type': 'application/json' } });
    }
  } catch {
    // KV 장애도 누락과 같이 Java 원본으로 보낸다.
  }
  return null;
}
