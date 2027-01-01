import {
  cityBusKey,
  completeCityBuses,
  DIRECTIONS,
  snapshot,
  type CompleteCityBusSnapshot,
} from '@api/koin-db/city-bus';
import { tago, type TagoArrival, type TagoLocation } from '@api/koin-db/city-bus-tago';

/** Java BusStation 선언 순서. 출발 순번 < 도착 순번이면 SOUTH(하교), 아니면 NORTH(등교)다. */
export const STATIONS = ['KOREATECH', 'STATION', 'TERMINAL'] as const;
export type Station = (typeof STATIONS)[number];
export type Direction = 'NORTH' | 'SOUTH';
/** Java BusStationNode(국토교통부 정류소 ID). */
export const STATION_NODES: Readonly<Record<Station, Readonly<Record<Direction, readonly string[]>>>> = {
  KOREATECH: { NORTH: ['CAB285000406'], SOUTH: ['CAB285000405'] },
  STATION: { NORTH: ['CAB285000655'], SOUTH: ['CAB285000656'] },
  TERMINAL: { NORTH: ['CAB285000686'], SOUTH: ['CAB285000685', 'CAB285010125'] },
};
export const NODE_IDS = STATIONS.flatMap((station) => [
  ...STATION_NODES[station].NORTH,
  ...STATION_NODES[station].SOUTH,
]);
/** Java CityBusRouteClient.AVAILABLE_CITY_BUS: 경유 노선 정보가 없을 때의 기본값이자 위치 추적 대상. */
export const TRACKED_BUS_NUMBERS: readonly number[] = [400, 402, 405];

/**
 * 도착 이력 수집 방식(CITY_BUS_TRACKING, 기본 location). 모두 운행 시간에만 TAGO를 1분마다 조회한다.
 * - off: 실시간은 도착 API 요청 시 조회(캐시)만, 이력 없음.
 * - arrival: 7개 정류소 도착 API로 캐시를 채우고, 추적 번호의 가장 가까운 버스가 사라지면 도착으로 기록(추정값).
 * - location: 추적 노선 위치 API로 차량이 정류소에 도달한 시각을 기록하고 도착 예정도 추정한다.
 *   위치·노선 API가 실패(미승인 403 등)하면 30분간 arrival 방식으로 대신 수집한다.
 */
export type TrackingMode = 'off' | 'arrival' | 'location';
export const trackingMode = (value: string | undefined): TrackingMode =>
  value === 'off' || value === 'arrival' ? value : 'location';

export interface LiveArrival {
  busNumber: number;
  /** 도착 예정 시각(epoch ms). */
  arrivalAt: number;
}
export interface HistoryQuery {
  nodes: string[];
  busNumber: number | null;
  weeks: number;
  now: number;
}
export interface HistoryDay {
  date: string;
  arrivals: { bus_number: number; arrival_time: string; estimated: boolean }[];
}

type Sql = Pick<SqlStorage, 'exec'>;
type Transaction = <T>(operation: () => T) => T;
type ArrivalEntry = LiveArrival & { routeId: string; remaining: number | null };
type CachedArrivals = { at: number; entries: ArrivalEntry[] | null };

interface Routes {
  /** 경유 노선을 마지막으로 모두 받은 KST 날짜. 다르면 하루 한 번 다시 받는다. */
  date: string | null;
  /** 정류소 → 경유 버스 번호(Java CityBusRouteCache). */
  nodeRoutes: Record<string, number[]>;
  /** 추적 번호(400·402·405)의 TAGO 노선 ID → 버스 번호. */
  tracked: Record<string, number>;
  /** 추적 노선 ID → 정류소 → 노선 내 순번(location 방식만 사용). */
  stops: Record<string, Record<string, number[]>>;
  /** 운행 시간(KST 자정 기준 분). end는 1440을 넘을 수 있다. */
  window: { start: number; end: number };
}
interface Vehicle {
  ord: number;
  at: number;
  /** [순번, 그 순번에서 처음 관측한 시각]. */
  trail: [number, number][];
}
type Vehicles = Record<string, { polledAt: number; vehicles: Record<string, Vehicle> }>;
/** 정류소 → 노선 ID → 직전 조회의 가장 가까운 버스. */
type Approaching = Record<
  string,
  { at: number; routes: Record<string, { number: number; arrtime: number; remaining: number }> }
>;

const MINUTE = 60_000;
const DAY = 86_400_000;
const KST_OFFSET = 9 * 3_600_000;
const ARRIVAL_CACHE_MS = 60_000;
const FAILURE_CACHE_MS = 30_000;
/**
 * TAGO 도착 API는 응답이 수 초씩 걸리거나 간헐적으로 실패한다. 마지막 성공값(도착 예정 시각은 절대 시각)을
 * 이 시간 동안 대체값으로 쓰고, 갱신은 REFRESH_WAIT_MS만 기다린다.
 */
const STALE_MS = 3 * MINUTE;
const REFRESH_WAIT_MS = 1500;
const RETRY_MS = 30 * MINUTE;
const MIN_POLL_GAP_MS = 40_000;
const POLL_FRESH_MS = 150_000;
const VEHICLE_EXPIRE_MS = 10 * MINUTE;
const HISTORY_RETENTION_MS = 56 * DAY;
const SAMPLE_RETENTION_MS = 14 * DAY;
const MAX_STOPS_AHEAD = 40;
/**
 * 위치 API는 종점에 닿은 차량을 종점 순번으로 보여 주지 않고 목록에서 빼거나 새 운행(순번 1)으로 돌린다.
 * 대상 정류소 이 정류소 수 안쪽에서 운행이 끝난 차량은 직전 조회와 이번 조회 사이에 도착한 것으로 본다.
 */
const END_STOPS = 3;
/** 종합터미널 ↔ 천안역 소요 시간. Java 시간표 규칙(+7분)과 TAGO 도착 API 실측(7.1~7.5분)이 같다. */
const TERMINAL_STATION_MS = 7 * MINUTE;
/** 종점 도착·기점 출발 기록을 배포한 시각(#209). 추정 터미널 시각이 이보다 이른 기록만 소급한다. */
const TERMINAL_BACKFILL_BEFORE = Date.parse('2026-12-14T13:23:00Z');
const MAX_ESTIMATE_MS = 2 * 3_600_000;
const MIN_SAMPLES = 3;
/** 시간표가 없을 때 운행 시간: 05:00 ~ 익일 00:30. */
const DEFAULT_WINDOW = { start: 300, end: 1470 };
/** 첫 기점 출발 15분 전부터 마지막 기점 출발 2시간 뒤(종점 도착 여유)까지 수집한다. */
const WINDOW_BEFORE = 15;
const WINDOW_AFTER = 120;
/** 도착 API의 가장 가까운 버스가 이 이내(남은 정류소·초)였다가 사라지면 정류소에 도착한 것으로 본다. */
const PASS_MAX_REMAINING = 2;
const PASS_MAX_SECONDS = 300;
const PASS_DEDUPE_MS = 3 * MINUTE;

const schema = [
  'CREATE TABLE IF NOT EXISTS meta (key TEXT PRIMARY KEY, value TEXT NOT NULL)',
  // 정류소 도착 이력(8주 보관). estimated=1은 조회 사이 보간·예정 시각 추정값이다.
  `CREATE TABLE IF NOT EXISTS arrivals (node_id TEXT NOT NULL, arrived_at INTEGER NOT NULL, route_id TEXT NOT NULL,
    bus_number INTEGER NOT NULL, vehicle_no TEXT NOT NULL, estimated INTEGER NOT NULL, source TEXT NOT NULL,
    PRIMARY KEY (node_id, arrived_at, route_id)) WITHOUT ROWID`,
  // location 방식 도착 예정 학습값: from_ord에서 처음 관측된 뒤 node 도착까지 걸린 초.
  `CREATE TABLE IF NOT EXISTS samples (route_id TEXT NOT NULL, node_id TEXT NOT NULL, from_ord INTEGER NOT NULL,
    observed_at INTEGER NOT NULL, seconds INTEGER NOT NULL)`,
  'CREATE INDEX IF NOT EXISTS samples_lookup ON samples (route_id, node_id, from_ord, observed_at)',
];

function kst(ms: number) {
  const date = new Date(ms + KST_OFFSET);
  return {
    date: date.toISOString().slice(0, 10),
    time: date.toISOString().slice(11, 19),
    minute: date.getUTCHours() * 60 + date.getUTCMinutes(),
  };
}

export function inWindow(window: Routes['window'], now: number): boolean {
  const { minute } = kst(now);
  return (minute >= window.start && minute <= window.end) || minute + 1440 <= window.end;
}

const busNumber = (value: string): number | null => (/^\d{1,9}$/.test(value) ? Number(value) : null);

/**
 * 천안 시내버스 실시간·도착 이력 원본(CityBusDurableObject 하나). DO SQLite와 메모리 캐시만 쓴다.
 * TAGO 키가 없거나 응답이 실패하면 remain은 null을 돌려 Java가 응답하게 한다.
 */
export class CityBusLive {
  private readonly cache = new Map<string, CachedArrivals>();
  /** 정류소별 마지막 성공 응답. */
  private readonly good = new Map<string, { at: number; entries: ArrivalEntry[] }>();
  private readonly pending = new Map<string, Promise<CachedArrivals>>();

  constructor(
    private readonly sql: Sql,
    private readonly transaction: Transaction,
    private readonly options: { key?: string; kv?: KVNamespace; mode: TrackingMode },
  ) {
    for (const statement of schema) sql.exec(statement);
  }

  private meta<T>(key: string): T | null {
    const [row] = this.sql.exec<{ value: string }>('SELECT value FROM meta WHERE key = ?', key).toArray();
    return row ? (JSON.parse(row.value) as T) : null;
  }

  private setMeta(key: string, value: unknown): void {
    this.sql.exec('INSERT OR REPLACE INTO meta (key, value) VALUES (?, ?)', key, JSON.stringify(value));
  }

  routes(): Routes | null {
    return this.meta<Routes>('routes');
  }

  /** cron 1분마다. 경유 노선은 하루 한 번, 수집은 운행 시간에만 한다. */
  async tick(now: number): Promise<void> {
    await this.refreshRoutes(now);
    const routes = this.routes();
    const mode = this.options.mode;
    if (routes) this.backfillTerminal(routes);
    if (!routes || mode === 'off' || !this.options.key) return;
    if (!inWindow(routes.window, now)) {
      // 운행 시간 밖: 다음 운행의 첫 관측을 이전 운행과 잇지 않는다.
      this.transaction(() => {
        this.setMeta('vehicles', {});
        this.setMeta('approaching', {});
      });
      return;
    }
    const last = this.meta<number>('polled_at');
    if (last !== null && now - last < MIN_POLL_GAP_MS && now >= last) return;
    this.setMeta('polled_at', now);
    const locationRetry = this.meta<number>('location_retry_at');
    if (mode === 'location' && (locationRetry === null || now >= locationRetry)) {
      if (await this.pollLocations(routes, now)) return;
      this.setMeta('location_retry_at', now + RETRY_MS);
    }
    await this.pollArrivals(now);
  }

  private async refreshRoutes(now: number): Promise<void> {
    const today = kst(now).date;
    const current = this.routes();
    const attempted = this.meta<number>('routes_attempt_at');
    if (current?.date === today || !this.options.key) return;
    if (attempted !== null && now - attempted < RETRY_MS && now >= attempted) return;
    this.setMeta('routes_attempt_at', now);
    const key = this.options.key;
    const results = await Promise.allSettled(NODE_IDS.map((node) => tago.throughRoutes(key, node)));
    const nodeRoutes: Record<string, number[]> = { ...current?.nodeRoutes };
    const found: Record<string, number> = {};
    let complete = true;
    results.forEach((result, index) => {
      if (result.status === 'rejected') {
        complete = false;
        return;
      }
      const numbers = new Set<number>();
      for (const route of result.value) {
        const number = busNumber(route.routeno);
        if (number === null) continue;
        numbers.add(number);
        if (TRACKED_BUS_NUMBERS.includes(number)) found[route.routeid] = number;
      }
      nodeRoutes[NODE_IDS[index]!] = [...numbers].sort((a, b) => a - b);
    });
    // 하루치를 모두 받았으면 노선 ID를 새로 정하고, 일부 실패면 어제 것과 합친다.
    const tracked = complete ? found : { ...current?.tracked, ...found };
    const stops: Routes['stops'] = {};
    for (const routeId of Object.keys(tracked)) {
      const known = current?.stops[routeId];
      if (known) stops[routeId] = known;
    }
    if (this.options.mode === 'location') {
      const routeIds = Object.keys(tracked);
      const lists = await Promise.allSettled(routeIds.map((routeId) => tago.routeStops(key, routeId)));
      // 실패한 노선은 차량이 보고한 순번만 남는데, 종점처럼 차량이 보고하지 않는 정류소는 빠진다. 30분 뒤 다시 받는다.
      lists.forEach((list, index) => {
        if (list.status === 'rejected') {
          complete = false;
          console.warn(
            `city-bus route stops ${routeIds[index]}: ${list.reason instanceof Error ? list.reason.message : 'failed'}`,
          );
          return;
        }
        const ords: Record<string, number[]> = {};
        for (const stop of list.value)
          if (NODE_IDS.includes(stop.nodeid)) (ords[stop.nodeid] ??= []).push(stop.nodeord);
        stops[routeIds[index]!] = ords;
      });
    }
    const window = await this.serviceWindow();
    this.transaction(() => {
      this.setMeta('routes', {
        date: complete ? today : (current?.date ?? null),
        nodeRoutes,
        tracked,
        stops,
        window,
      } satisfies Routes);
      this.sql.exec('DELETE FROM arrivals WHERE arrived_at < ?', now - HISTORY_RETENTION_MS);
      this.sql.exec('DELETE FROM samples WHERE observed_at < ?', now - SAMPLE_RETENTION_MS);
    });
  }

  /**
   * 종점·기점 도착을 기록하지 못하던 동안의 종합터미널 이력을 같은 차량의 천안역 기록으로 채운다.
   * 천안방면은 천안역 + 7분(종점 도착), 병천방면은 천안역 − 7분(기점 출발)이며 모두 추정값(source=backfill)이다.
   * 노선·방향마다 한 번이며, 두 정류소 순번을 아직 모르는 노선은 알게 된 뒤에 채운다.
   */
  private backfillTerminal(routes: Routes): void {
    const done = this.meta<string[]>('terminal_backfill_routes') ?? [];
    const added: string[] = [];
    const legs = [
      {
        station: STATION_NODES.STATION.SOUTH[0]!,
        terminals: STATION_NODES.TERMINAL.SOUTH,
        offset: TERMINAL_STATION_MS,
      },
      {
        station: STATION_NODES.STATION.NORTH[0]!,
        terminals: STATION_NODES.TERMINAL.NORTH,
        offset: -TERMINAL_STATION_MS,
      },
    ];
    this.transaction(() => {
      for (const [routeId, ords] of Object.entries(routes.stops)) {
        for (const leg of legs) {
          const terminal = leg.terminals.find((node) => ords[node]);
          const stationOrd = ords[leg.station]?.[0];
          const terminalOrd = terminal ? ords[terminal]?.[0] : undefined;
          // 천안방면은 천안역 → 터미널, 병천방면은 터미널 → 천안역 순서인 노선만 잇는다.
          if (!terminal || stationOrd === undefined || terminalOrd === undefined) continue;
          if (leg.offset > 0 ? stationOrd >= terminalOrd : terminalOrd >= stationOrd) continue;
          const id = `${routeId}:${terminal}`;
          if (done.includes(id)) continue;
          this.sql.exec(
            `INSERT OR IGNORE INTO arrivals (node_id, arrived_at, route_id, bus_number, vehicle_no, estimated, source)
              SELECT ?, arrived_at + ?, route_id, bus_number, vehicle_no, 1, 'backfill'
              FROM arrivals WHERE node_id = ? AND route_id = ? AND arrived_at + ? < ?`,
            terminal,
            leg.offset,
            leg.station,
            routeId,
            leg.offset,
            TERMINAL_BACKFILL_BEFORE,
          );
          added.push(id);
        }
      }
      if (added.length) this.setMeta('terminal_backfill_routes', [...done, ...added]);
    });
  }

  /** BATCH_KV 시내버스 시간표(기점 출발 시각) 전체에서 운행 시간을 구한다. 공휴일 판단이 없으므로 모든 요일을 합친다. */
  private async serviceWindow(): Promise<Routes['window']> {
    const kv = this.options.kv;
    if (!kv) return DEFAULT_WINDOW;
    let current: CompleteCityBusSnapshot | null = null;
    try {
      current = completeCityBuses(await kv.get('koin:bus:city:v2', 'json'));
    } catch {
      // New batch data is optional: retain Pi timetable and default-window fallbacks.
    }
    const values =
      current ??
      (await (async () => {
        const keys = TRACKED_BUS_NUMBERS.flatMap((number) => Object.keys(DIRECTIONS).map((d) => cityBusKey(number, d)));
        const legacy = await Promise.allSettled(keys.map((key) => kv.get(key, 'json')));
        return legacy.flatMap((value) => {
          const parsed = value.status === 'fulfilled' ? snapshot.safeParse(value.value) : null;
          return parsed?.success ? [parsed.data] : [];
        });
      })());
    const minutes = values.flatMap((value) =>
      value.records.flatMap((record) =>
        record.departInfo.map((time) => {
          const minute = Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
          // 03시 전 출발은 전날 운행의 심야 차편이다.
          return minute < 180 ? minute + 1440 : minute;
        }),
      ),
    );
    if (!minutes.length) return DEFAULT_WINDOW;
    return { start: Math.max(0, Math.min(...minutes) - WINDOW_BEFORE), end: Math.max(...minutes) + WINDOW_AFTER };
  }

  /**
   * 정류소 도착 API(조회 시각 기준 예정 시각). 성공은 60초, 실패는 30초 캐시한다. 동시 요청은 한 번만 호출한다.
   * 3분 안의 성공값이 있으면 갱신을 1.5초만 기다리고, 늦거나 실패하면 그 성공값으로 답한다. 없으면 null.
   */
  private async arrivals(node: string, now: number): Promise<ArrivalEntry[] | null> {
    const cached = this.cache.get(node);
    const fresh =
      cached && now >= cached.at && now - cached.at < (cached.entries ? ARRIVAL_CACHE_MS : FAILURE_CACHE_MS);
    if (fresh && cached.entries) return cached.entries;
    let request = this.pending.get(node);
    if (!fresh && !request) {
      request = this.fetchArrivals(node, now).finally(() => this.pending.delete(node));
      this.pending.set(node, request);
    }
    const good = this.good.get(node);
    const fallback = good && now >= good.at && now - good.at < STALE_MS ? good.entries : null;
    if (!request) return fallback;
    if (!fallback) return (await request).entries;
    const late = Promise.withResolvers<null>();
    const timer = setTimeout(late.resolve, REFRESH_WAIT_MS, null);
    try {
      return (await Promise.race([request, late.promise]))?.entries ?? fallback;
    } finally {
      clearTimeout(timer);
    }
  }

  private async fetchArrivals(node: string, now: number): Promise<CachedArrivals> {
    let items: TagoArrival[] | null = null;
    if (this.options.key) {
      try {
        items = await tago.arrivals(this.options.key, node);
      } catch (error) {
        console.warn(`city-bus arrivals ${node}: ${error instanceof Error ? error.message : 'failed'}`);
        items = null;
      }
    }
    const value: CachedArrivals = {
      at: now,
      entries:
        items?.flatMap((item) => {
          const number = busNumber(item.routeno);
          if (number === null || item.nodeid !== node) return [];
          return [
            {
              busNumber: number,
              routeId: item.routeid,
              arrivalAt: now + item.arrtime * 1000,
              remaining: item.arrprevstationcnt ?? null,
            },
          ];
        }) ?? null,
    };
    this.cache.set(node, value);
    if (value.entries) this.good.set(node, { at: now, entries: value.entries });
    return value;
  }

  private record(
    node: string,
    routeId: string,
    number: number,
    vehicle: string,
    at: number,
    estimated: boolean,
    source: string,
  ) {
    this.sql.exec(
      'INSERT OR IGNORE INTO arrivals (node_id, arrived_at, route_id, bus_number, vehicle_no, estimated, source) VALUES (?, ?, ?, ?, ?, ?, ?)',
      node,
      Math.round(at),
      routeId,
      number,
      vehicle,
      estimated ? 1 : 0,
      source,
    );
  }

  /**
   * 7개 정류소 도착 API. 노선별 가장 가까운 버스(남은 정류소 ≤2, ≤300초)가 다음 조회에서 사라지거나
   * 더 먼 버스(남은 정류소 증가)로 바뀌면 그 버스가 직전 예정 시각에 도착한 것으로 기록한다(차량 번호 없음, 추정값).
   */
  private async pollArrivals(now: number): Promise<void> {
    const results = await Promise.all(NODE_IDS.map((node) => this.fetchArrivals(node, now)));
    this.transaction(() => {
      const state = this.meta<Approaching>('approaching') ?? {};
      results.forEach((result, index) => {
        const node = NODE_IDS[index]!;
        if (!result.entries) return;
        const nearest: Approaching[string]['routes'] = {};
        for (const entry of result.entries) {
          if (!TRACKED_BUS_NUMBERS.includes(entry.busNumber)) continue;
          const seconds = Math.round((entry.arrivalAt - now) / 1000);
          const previous = nearest[entry.routeId];
          if (entry.remaining !== null && (!previous || seconds < previous.arrtime)) {
            nearest[entry.routeId] = { number: entry.busNumber, arrtime: seconds, remaining: entry.remaining };
          }
        }
        const before = state[node];
        if (before && now - before.at <= 3 * MINUTE) {
          for (const [routeId, bus] of Object.entries(before.routes)) {
            if (bus.remaining > PASS_MAX_REMAINING || bus.arrtime > PASS_MAX_SECONDS) continue;
            const next = nearest[routeId];
            if (next && next.remaining <= bus.remaining) continue;
            const at = Math.min(Math.max(before.at + bus.arrtime * 1000, before.at), now);
            const recent = this.sql
              .exec(
                'SELECT 1 FROM arrivals WHERE node_id = ? AND route_id = ? AND arrived_at > ?',
                node,
                routeId,
                at - PASS_DEDUPE_MS,
              )
              .toArray();
            if (!recent.length) this.record(node, routeId, bus.number, '', at, true, 'arrival');
          }
        }
        state[node] = { at: now, routes: nearest };
      });
      this.setMeta('approaching', state);
    });
  }

  /**
   * 추적 노선 위치 API. 차량 순번이 대상 정류소 순번에 닿거나 지나치면 도착으로 기록한다(지나친 경우 조회 사이 보간).
   * 모든 노선이 실패하면 false(위치 API 사용 불가).
   */
  private async pollLocations(routes: Routes, now: number): Promise<boolean> {
    const key = this.options.key!;
    const routeIds = Object.keys(routes.tracked);
    if (!routeIds.length) return false;
    const results = await Promise.allSettled(routeIds.map((routeId) => tago.busLocations(key, routeId)));
    const failed = results.flatMap((result) => (result.status === 'rejected' ? [result.reason] : []));
    if (failed.length)
      console.warn(
        `city-bus locations ${failed.length}/${results.length} failed: ${failed.map((error) => (error instanceof Error ? error.message : 'failed')).join('; ')}`,
      );
    if (failed.length === results.length) return false;
    this.transaction(() => {
      const state = this.meta<Vehicles>('vehicles') ?? {};
      // 노선정보 API를 못 받았어도 차량이 대상 정류소에 있을 때 보고한 순번으로 정류소 순번을 익힌다.
      const latest = this.routes() ?? routes;
      results.forEach((result, index) => {
        if (result.status !== 'fulfilled') return;
        const routeId = routeIds[index]!;
        const stops = (latest.stops[routeId] ??= {});
        for (const item of result.value) {
          if (!NODE_IDS.includes(item.nodeid)) continue;
          const ords = (stops[item.nodeid] ??= []);
          if (!ords.includes(item.nodeord)) ords.push(item.nodeord);
        }
        state[routeId] = this.track(routeId, latest, state[routeId]?.vehicles ?? {}, result.value, now);
      });
      this.setMeta('routes', latest);
      this.setMeta('vehicles', state);
    });
    return true;
  }

  private track(
    routeId: string,
    routes: Routes,
    vehicles: Record<string, Vehicle>,
    items: TagoLocation[],
    now: number,
  ): Vehicles[string] {
    const number = routes.tracked[routeId]!;
    const targets = Object.entries(routes.stops[routeId] ?? {}).flatMap(([node, ords]) =>
      ords.map((ord) => ({ node, ord })),
    );
    const next: Record<string, Vehicle> = {};
    // 종점 부근에서 운행을 마친 차량: 종점(대상 정류소) 도착을 직전 조회와 이번 조회의 중간 시각으로 기록한다.
    const finish = (vehicleNo: string, previous: Vehicle) => {
      if (now - previous.at > VEHICLE_EXPIRE_MS) return;
      for (const target of targets) {
        const gap = target.ord - previous.ord;
        if (gap <= 0 || gap > END_STOPS) continue;
        this.record(target.node, routeId, number, vehicleNo, (previous.at + now) / 2, true, 'location');
      }
    };
    for (const item of items) {
      const previous = vehicles[item.vehicleno];
      if (!previous || item.nodeord < previous.ord || now - previous.at > VEHICLE_EXPIRE_MS) {
        // 새 차량이거나 새 운행(순번 감소)이다. 이전 궤적과 잇지 않는다.
        if (previous && item.nodeord < previous.ord) finish(item.vehicleno, previous);
        next[item.vehicleno] = { ord: item.nodeord, at: now, trail: [[item.nodeord, now]] };
        continue;
      }
      if (item.nodeord > previous.ord) {
        // 기점처럼 처음 관측된 정류소에 서 있던 차량은 도착이 아니라 출발이 의미 있다. 떠난 시각을 추정해 기록한다.
        if (previous.trail.length === 1) {
          for (const target of targets) {
            if (target.ord !== previous.ord) continue;
            const at = previous.at + (now - previous.at) / (2 * (item.nodeord - previous.ord));
            this.record(target.node, routeId, number, item.vehicleno, at, true, 'location');
          }
        }
        for (const target of targets) {
          if (target.ord <= previous.ord || target.ord > item.nodeord) continue;
          const exact = target.ord === item.nodeord;
          const at = exact
            ? now
            : previous.at + ((now - previous.at) * (target.ord - previous.ord)) / (item.nodeord - previous.ord);
          this.record(target.node, routeId, number, item.vehicleno, at, !exact, 'location');
          for (const [ord, seen] of previous.trail) {
            const seconds = Math.round((at - seen) / 1000);
            if (ord >= target.ord || target.ord - ord > MAX_STOPS_AHEAD || seconds <= 0) continue;
            if (seconds * 1000 > MAX_ESTIMATE_MS) continue;
            this.sql.exec(
              'INSERT INTO samples (route_id, node_id, from_ord, observed_at, seconds) VALUES (?, ?, ?, ?, ?)',
              routeId,
              target.node,
              ord,
              now,
              seconds,
            );
          }
        }
        previous.trail.push([item.nodeord, now]);
        if (previous.trail.length > 60) previous.trail.splice(0, previous.trail.length - 60);
        previous.ord = item.nodeord;
      }
      previous.at = now;
      next[item.vehicleno] = previous;
    }
    for (const [vehicleNo, previous] of Object.entries(vehicles)) {
      if (!next[vehicleNo]) finish(vehicleNo, previous);
    }
    return { polledAt: now, vehicles: next };
  }

  private median(routeId: string, node: string, ord: number): number | null {
    const rows = this.sql
      .exec<{ seconds: number }>(
        'SELECT seconds FROM samples WHERE route_id = ? AND node_id = ? AND from_ord = ? ORDER BY observed_at DESC LIMIT 15',
        routeId,
        node,
        ord,
      )
      .toArray()
      .map((row) => row.seconds)
      .sort((a, b) => a - b);
    return rows.length < MIN_SAMPLES ? null : rows[Math.floor(rows.length / 2)]!;
  }

  /**
   * location 방식 도착 예정. 정류소를 지나는 추적 노선이 모두 최근 조회됐고 접근 차량마다 학습값이 있을 때만
   * 해당 버스 번호를 책임진다. 아니면 null(도착 API로 대체).
   */
  private estimate(routes: Routes, node: string, now: number): { numbers: Set<number>; entries: LiveArrival[] } | null {
    const vehicles = this.meta<Vehicles>('vehicles') ?? {};
    const serving = Object.entries(routes.stops).filter(([routeId, stops]) => routes.tracked[routeId] && stops[node]);
    if (!serving.length) return null;
    const entries: LiveArrival[] = [];
    for (const [routeId, stops] of serving) {
      const route = vehicles[routeId];
      if (!route || now - route.polledAt > POLL_FRESH_MS || now < route.polledAt) return null;
      for (const target of stops[node]!) {
        for (const vehicle of Object.values(route.vehicles)) {
          if (vehicle.ord >= target || target - vehicle.ord > MAX_STOPS_AHEAD) continue;
          const seconds = this.median(routeId, node, vehicle.ord);
          if (seconds === null) return null;
          const seen = vehicle.trail[vehicle.trail.length - 1]![1];
          // 예정보다 늦은 차량은 곧 도착(30초)으로 둔다.
          const arrivalAt = Math.max(seen + seconds * 1000, now + 30_000);
          if (arrivalAt - now <= MAX_ESTIMATE_MS) entries.push({ busNumber: routes.tracked[routeId]!, arrivalAt });
        }
      }
    }
    return { numbers: new Set(serving.map(([routeId]) => routes.tracked[routeId]!)), entries };
  }

  /**
   * GET /bus 시내버스: 출발 정류소들의 도착 예정 중 출발·도착 정류소를 모두 지나는 번호만(Java CityBusService).
   * 운행 시간 밖에는 TAGO를 부르지 않고 빈 목록이다. 필요한 도착 API가 실패하면 null.
   */
  async remain(departNodes: string[], arrivalNodes: string[], now: number): Promise<LiveArrival[] | null> {
    const routes = this.routes();
    const numbersOf = (nodes: string[]) => {
      const numbers = new Set(nodes.flatMap((node) => routes?.nodeRoutes[node] ?? []));
      return numbers.size ? numbers : new Set(TRACKED_BUS_NUMBERS);
    };
    const arrival = numbersOf(arrivalNodes);
    const allowed = new Set([...numbersOf(departNodes)].filter((number) => arrival.has(number)));
    if (!inWindow(routes?.window ?? DEFAULT_WINDOW, now)) return [];
    const result: LiveArrival[] = [];
    for (const node of departNodes) {
      const located = this.options.mode === 'location' && routes ? this.estimate(routes, node, now) : null;
      const covered = located?.numbers ?? new Set<number>();
      if (located) result.push(...located.entries.filter((entry) => allowed.has(entry.busNumber)));
      if ([...allowed].every((number) => covered.has(number))) continue;
      const entries = await this.arrivals(node, now);
      if (!entries) return null;
      for (const entry of entries) {
        if (allowed.has(entry.busNumber) && !covered.has(entry.busNumber)) {
          result.push({ busNumber: entry.busNumber, arrivalAt: entry.arrivalAt });
        }
      }
    }
    return result;
  }

  /** 지난 `weeks`주 같은 요일, 현재 KST 시각 ±30분의 실제 도착 기록(최근 주부터). */
  history({ nodes, busNumber: number, weeks, now }: HistoryQuery): HistoryDay[] {
    const placeholders = nodes.map(() => '?').join(', ');
    const days: HistoryDay[] = [];
    for (let week = 1; week <= weeks; week += 1) {
      const center = now - week * 7 * DAY;
      const bindings: (string | number)[] = [...nodes, center - 30 * MINUTE, center + 30 * MINUTE];
      if (number !== null) bindings.push(number);
      const rows = this.sql
        .exec<{ bus_number: number; arrived_at: number; estimated: number }>(
          `SELECT bus_number, arrived_at, estimated FROM arrivals WHERE node_id IN (${placeholders})
            AND arrived_at BETWEEN ? AND ?${number === null ? '' : ' AND bus_number = ?'} ORDER BY arrived_at, bus_number`,
          ...bindings,
        )
        .toArray();
      days.push({
        date: kst(center).date,
        arrivals: rows.map((row) => ({
          bus_number: row.bus_number,
          arrival_time: kst(row.arrived_at).time,
          estimated: row.estimated === 1,
        })),
      });
    }
    return days;
  }
}
