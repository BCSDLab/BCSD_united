import { parse } from 'parse5';

const ORIGIN = 'https://its.cheonan.go.kr';
const DAYS = ['평일', '주말', '공휴일', '임시'];
const ROUTES = new Map([
  [400, '병천3리'],
  [402, '황사동'],
  [405, '유관순열사사적지'],
]);
const TIME = /^(?:[01]\d|2[0-3]):[0-5]\d$/;
const HEADERS = { 'User-Agent': 'KOIN/1.0 (BCSDLab campus bus timetable; public Cheonan BIS)' };

/** @typedef {import('parse5').DefaultTreeAdapterTypes.Node} Node */
/** @typedef {import('parse5').DefaultTreeAdapterTypes.Element} Element */
/** @param {Node} node @returns {node is Element} */
const element = (node) => 'tagName' in node;
/** @param {Node} node @returns {Node[]} */
const children = (node) => ('childNodes' in node ? node.childNodes : []);
/** @param {Node} node @returns {string} */
const text = (node) => ('value' in node ? node.value : children(node).map(text).join(''));
/** @param {Node} root @param {(node: Element) => boolean} match @returns {Element[]} */
function find(root, match) {
  /** @type {Element[]} */ const found = [];
  /** @param {Node} node */ function walk(node) {
    if (element(node) && match(node)) found.push(node);
    for (const child of children(node)) walk(child);
  }
  walk(root);
  return found;
}
/** @param {Node} root @param {(node: Element) => boolean} match */
function one(root, match) {
  const found = find(root, match);
  if (found.length !== 1) throw new Error(`Unexpected BIS page structure (${found.length} matches)`);
  return found[0];
}
/** @param {Element} node @param {string} name */
const hasClass = (node, name) =>
  node.attrs
    .find((attr) => attr.name === 'class')
    ?.value.split(/\s+/)
    .includes(name) ?? false;

/** @param {Response} response @param {number} limit */
async function boundedBody(response, limit) {
  const length = Number(response.headers.get('Content-Length'));
  if (length > limit) throw new Error('Oversized BIS response');
  if (!response.body) throw new Error('Empty BIS response');
  const decoder = new TextDecoder('utf-8', { fatal: true, ignoreBOM: false });
  let total = 0;
  let body = '';
  for await (const chunk of response.body) {
    total += chunk.byteLength;
    if (total > limit) throw new Error('Oversized BIS response');
    body += decoder.decode(chunk, { stream: true });
  }
  if (!total) throw new Error('Empty BIS response');
  return body + decoder.decode();
}

/** @param {typeof fetch} read @param {string} path @param {RequestInit} options @param {number} limit */
async function request(read, path, options, limit) {
  const url = `${ORIGIN}${path}`;
  const response = await read(url, { ...options, redirect: 'manual', headers: { ...HEADERS, ...options.headers } });
  if (response.status !== 200 || response.redirected || (response.url && response.url !== url))
    throw new Error(`Unexpected BIS response for ${path}: ${response.status}`);
  return boundedBody(response, limit);
}

/** @param {unknown} value @returns {value is Record<string, unknown>} */
const object = (value) => typeof value === 'object' && value !== null && !Array.isArray(value);
/** @param {unknown} value @param {string} field */
function string(value, field) {
  if (typeof value !== 'string' || !value.trim()) throw new Error(`Invalid BIS ${field}`);
  return value;
}
/** @param {unknown} value @param {string} field */
function resultList(value, field) {
  if (!object(value) || !Array.isArray(value.resultList) || !value.resultList.length)
    throw new Error(`Missing BIS ${field}`);
  return value.resultList;
}
/** @param {string} body @param {string} field */
function jsonList(body, field) {
  return resultList(JSON.parse(body), field);
}

/** @param {string} html @param {number} number @param {string} start @param {string} end @param {string} explanation */
function timetable(html, number, start, end, explanation) {
  const doc = parse(html, { sourceCodeLocationInfo: true });
  if (text(one(doc, (node) => node.tagName === 'title')).trim() !== '천안교통정보센터')
    throw new Error('Wrong BIS timetable page');
  const wrapper = one(doc, (node) => node.tagName === 'div' && hasClass(node, 'timeTalbeWrap'));
  const info = one(wrapper, (node) => node.tagName === 'div' && hasClass(node, 'routeInfo'));
  if (!wrapper.sourceCodeLocation?.endTag || !info.sourceCodeLocation?.endTag)
    throw new Error('Incomplete BIS timetable page');
  const heading = text(one(info, (node) => node.tagName === 'dt'))
    .replace(/\s+/g, ' ')
    .trim();
  if (heading !== `${number}번 ${explanation.trim()}`) throw new Error('Wrong BIS route heading');
  const details = find(info, (node) => node.tagName === 'strong').map((node) => text(node).replace(/\s+/g, ' ').trim());
  if (details.length !== 2 || details[0] !== `기점 : ${start}` || details[1] !== `종점 : ${end}`)
    throw new Error('Wrong BIS route endpoints');
  const table = one(wrapper, (node) => node.tagName === 'div' && hasClass(node, 'timeTable-wrap'));
  if (!table.sourceCodeLocation?.endTag) throw new Error('Incomplete BIS timetable');
  const columns = children(table)
    .filter(element)
    .filter((node) => hasClass(node, 'timeTable'));
  if (columns.length !== DAYS.length) throw new Error('Incomplete BIS day slots');
  return columns.map((column, index) => {
    const dl = one(column, (node) => node.tagName === 'dl');
    if (
      !column.sourceCodeLocation?.endTag ||
      !dl.sourceCodeLocation?.endTag ||
      text(one(dl, (node) => node.tagName === 'dt')).trim() !== `${DAYS[index]} 출발시간`
    )
      throw new Error('Invalid BIS day slot');
    const departures = find(dl, (node) => node.tagName === 'dd').map((node) => {
      if (!node.sourceCodeLocation?.endTag) throw new Error('Incomplete BIS departure');
      const time = text(node).trim();
      if (!TIME.test(time)) throw new Error(`Invalid BIS departure: ${time}`);
      return time;
    });
    if (index === 0 && !departures.length) throw new Error('Empty BIS weekday timetable');
    return { dayOfWeek: DAYS[index], departInfo: departures };
  });
}

/** @template T,U @param {T[]} entries @param {number} concurrency @param {(entry:T) => Promise<U>} work @returns {Promise<U[]>} */
async function limited(entries, concurrency, work) {
  /** @type {U[]} */ const results = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: Math.min(entries.length, concurrency) }, async () => {
      while (next < entries.length) {
        const index = next++;
        results[index] = await work(entries[index]);
      }
    }),
  );
  return results;
}

/** Collect six raw-origin timetables atomically; callers must write only after the whole array resolves.
 * @param {number} now @param {typeof fetch} read
 */
export async function collectCityBuses(now, read = fetch) {
  if (!Number.isFinite(now)) throw new Error('Invalid collection time');
  const updatedAt = new Date(now + 9 * 3600_000).toISOString().slice(0, 19).replace('T', ' ');
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 25_000);
  const signal = controller.signal;
  try {
    const routes = (
      await limited([...ROUTES], 3, async ([number, other]) => {
        const body = await request(
          read,
          '/bis/getBusTimeTable.do',
          {
            method: 'POST',
            body: new URLSearchParams({ thisPage: '1', searchKeyword: String(number) }),
            headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
            signal,
          },
          64_000,
        );
        const list = jsonList(body, 'routes');
        if (list.length !== 2) throw new Error(`Incomplete BIS routes for ${number}`);
        const seen = new Set();
        return list.map((route) => {
          if (
            !object(route) ||
            route.ROUTE_NAME !== String(number) ||
            typeof route.ROUTE_ID !== 'number' ||
            !Number.isSafeInteger(route.ROUTE_ID) ||
            route.ROUTE_ID <= 0 ||
            (route.ED_STOP_NAME !== other && route.ED_STOP_NAME !== '종합터미널') ||
            route.ST_STOP_NAME !== (route.ED_STOP_NAME === other ? '종합터미널' : other) ||
            seen.has(route.ED_STOP_NAME)
          )
            throw new Error(`Wrong BIS route for ${number}`);
          seen.add(route.ED_STOP_NAME);
          return { number, id: route.ROUTE_ID, start: string(route.ST_STOP_NAME, 'start'), end: route.ED_STOP_NAME };
        });
      })
    ).flat();
    if (new Set(routes.map((route) => route.id)).size !== 6) throw new Error('Duplicate BIS route ID');
    const info = await limited(routes, 3, async (route) => {
      const list = jsonList(
        await request(read, `/bis/getRouteList.do?searchKeyword=${route.id}`, { signal }, 64_000),
        'route detail',
      );
      if (list.length !== 1 || !object(list[0])) throw new Error('Ambiguous BIS route detail');
      const detail = list[0];
      if (
        detail.ROUTE_ID !== route.id ||
        detail.ROUTE_NAME !== String(route.number) ||
        detail.ST_STOP_NAME !== route.start ||
        detail.ED_STOP_NAME !== route.end
      )
        throw new Error('Mismatched BIS route detail');
      const explanation = string(detail.ROUTE_EXPLAIN, 'explanation');
      const params = new URLSearchParams({
        routeName: String(route.number),
        routeDirection: string(detail.ROUTE_DIRECTION, 'direction'),
        relayAreacode: String(detail.RELAY_AREACODE),
        routeExplain: explanation,
        stName: route.start,
        edName: route.end,
      });
      if (!/^\d+$/.test(params.get('routeDirection') ?? '') || !/^\d+$/.test(params.get('relayAreacode') ?? ''))
        throw new Error('Invalid BIS route parameters');
      return { ...route, path: `/bis/showBusTimeTable.do?${params}`, explanation };
    });
    return await limited(info, 3, async ({ number, start, end, path, explanation }) => ({
      schemaVersion: 1,
      kind: 'city_bus',
      busNumber: number,
      direction: end,
      updatedAt,
      records: timetable(await request(read, path, { signal }, 256_000), number, start, end, explanation),
    }));
  } catch (error) {
    controller.abort();
    throw error;
  } finally {
    clearTimeout(timeout);
  }
}
