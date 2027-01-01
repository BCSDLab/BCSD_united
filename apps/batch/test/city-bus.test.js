import assert from 'node:assert/strict';
import test from 'node:test';
import { collectCityBuses } from '../src/city-bus.js';

const OTHER = new Map([
  [400, '병천3리'],
  [402, '황사동'],
  [405, '유관순열사사적지'],
]);
const IDS = new Map([
  [400, 142],
  [402, 146],
  [405, 407],
]);
const DAYS = ['평일', '주말', '공휴일', '임시'];
const NOW = Date.parse('2027-01-01T00:00:08Z');

function routes(number) {
  const other = OTHER.get(number);
  const id = IDS.get(number);
  return [
    { ROUTE_ID: id, ROUTE_NAME: String(number), ST_STOP_NAME: '종합터미널', ED_STOP_NAME: other },
    { ROUTE_ID: id + 1, ROUTE_NAME: String(number), ST_STOP_NAME: other, ED_STOP_NAME: '종합터미널' },
  ];
}

function html(route, times = [['06:00', '23:58'], ['07:10'], [], []]) {
  return `<!doctype html><html><head><title>천안교통정보센터</title></head><body>
    <div class="timeTalbeWrap"><div class="searchDetail"><div class="routeInfo"><dl>
    <dt>${route.ROUTE_NAME}번 ${route.ROUTE_EXPLAIN ?? `${route.ED_STOP_NAME} 방면`} </dt>
    <dd><strong>기점 : ${route.ST_STOP_NAME}</strong><strong>종점 : ${route.ED_STOP_NAME}</strong></dd>
    </dl></div><div class="timeTable-wrap">${DAYS.map(
      (day, index) =>
        `<div class="timeTable"><dl><dt>${day} 출발시간</dt>${times[index].map((time) => `<dd>${time}</dd>`).join('')}</dl></div>`,
    ).join('')}</div></div></div></body></html>`;
}

/** Fake only the public BIS calls and preserve the same route identity through every step. */
function bis(rewrite = (_, response) => response) {
  const calls = [];
  let active = 0;
  let peak = 0;
  const read = async (input, init) => {
    active++;
    peak = Math.max(peak, active);
    try {
      const url = new URL(input);
      calls.push({ url, init });
      assert.equal(url.origin, 'https://its.cheonan.go.kr');
      assert.equal(init.redirect, 'manual');
      assert.match(init.headers['User-Agent'], /KOIN.*BCSDLab/);
      assert.ok(init.signal);
      let body;
      if (url.pathname === '/bis/getBusTimeTable.do') {
        assert.equal(init.method, 'POST');
        assert.equal(init.headers['Content-Type'], 'application/x-www-form-urlencoded');
        assert.equal(init.body.get('thisPage'), '1');
        const number = Number(init.body.get('searchKeyword'));
        body = JSON.stringify({ resultList: routes(number) });
      } else if (url.pathname === '/bis/getRouteList.do') {
        assert.equal(init.method, undefined);
        const id = Number(url.searchParams.get('searchKeyword'));
        const route = [...OTHER.keys()].flatMap(routes).find((value) => value.ROUTE_ID === id);
        assert.ok(route);
        body = JSON.stringify({
          resultList: [
            {
              ...route,
              ROUTE_DIRECTION: '1',
              RELAY_AREACODE: 285,
              ROUTE_EXPLAIN:
                route.ROUTE_NAME === '405' && route.ED_STOP_NAME !== '종합터미널'
                  ? '유관순열사적지 방면(급행)'
                  : `${route.ED_STOP_NAME} 방면`,
            },
          ],
        });
      } else {
        assert.equal(url.pathname, '/bis/showBusTimeTable.do');
        assert.equal(init.method, undefined);
        const route = [...OTHER.keys()]
          .flatMap(routes)
          .find(
            (value) =>
              value.ROUTE_NAME === url.searchParams.get('routeName') &&
              value.ST_STOP_NAME === url.searchParams.get('stName') &&
              value.ED_STOP_NAME === url.searchParams.get('edName'),
          );
        assert.ok(route);
        body = html({ ...route, ROUTE_EXPLAIN: url.searchParams.get('routeExplain') });
      }
      await Promise.resolve();
      return rewrite(url, new Response(body, { status: 200 }), body);
    } finally {
      active--;
    }
  };
  return {
    read,
    calls,
    get peak() {
      return peak;
    },
  };
}

test('collects exactly six route/direction records, four day slots and raw origin minutes', async () => {
  const service = bis();
  const collected = await collectCityBuses(NOW, service.read);
  assert.equal(collected.length, 6);
  assert.equal(service.calls.length, 15);
  assert.equal(service.peak, 3);
  assert.deepEqual(
    collected.map(({ busNumber, direction }) => [busNumber, direction]),
    [
      [400, '병천3리'],
      [400, '종합터미널'],
      [402, '황사동'],
      [402, '종합터미널'],
      [405, '유관순열사사적지'],
      [405, '종합터미널'],
    ],
  );
  for (const item of collected) {
    assert.deepEqual(Object.keys(item), ['schemaVersion', 'kind', 'busNumber', 'direction', 'updatedAt', 'records']);
    assert.equal(item.schemaVersion, 1);
    assert.equal(item.kind, 'city_bus');
    assert.equal(item.updatedAt, '2027-01-01 09:00:08');
    assert.deepEqual(
      item.records,
      DAYS.map((dayOfWeek, index) => ({
        dayOfWeek,
        departInfo: [['06:00', '23:58'], ['07:10'], [], []][index],
      })),
    );
  }
});

test('rejects incomplete, WAF, redirect and mismatched route responses atomically', async () => {
  const cases = [
    (url, response) =>
      url.pathname === '/bis/getBusTimeTable.do' ? new Response('{"resultList":[]}', { status: 200 }) : response,
    (url, response) =>
      url.pathname === '/bis/getBusTimeTable.do'
        ? new Response(JSON.stringify({ resultList: [routes(400)[0]] }))
        : response,
    (url, response) =>
      url.pathname === '/bis/getBusTimeTable.do'
        ? new Response(JSON.stringify({ resultList: [routes(400)[0], routes(400)[0]] }))
        : response,
    (url, response) =>
      url.pathname === '/bis/getRouteList.do'
        ? new Response(
            JSON.stringify({
              resultList: [{ ...routes(400)[0], ROUTE_DIRECTION: '1', RELAY_AREACODE: 285, ROUTE_EXPLAIN: '방면 ' }],
            }),
          )
        : response,
    (url, response) =>
      url.pathname === '/bis/showBusTimeTable.do' ? new Response('<html>WAF challenge</html>') : response,
    (url, response, body) =>
      url.pathname === '/bis/showBusTimeTable.do' ? new Response(body.slice(0, -35)) : response,
    (url, response, body) =>
      url.pathname === '/bis/showBusTimeTable.do' ? new Response(body.replace('23:58', '24:58')) : response,
    (url, response, body) =>
      url.pathname === '/bis/showBusTimeTable.do' ? new Response(body.replace('종점 : ', '종점 : 다른')) : response,
    (url, response, body) =>
      url.pathname === '/bis/showBusTimeTable.do'
        ? new Response(body.replace('공휴일 출발시간', '평일 출발시간'))
        : response,
    (url, response, body) =>
      url.pathname === '/bis/showBusTimeTable.do'
        ? new Response(body.replace('<div class="timeTable"><dl><dt>임시 출발시간</dt></dl></div>', ''))
        : response,
    (url, response, body) =>
      url.pathname === '/bis/showBusTimeTable.do'
        ? new Response(body.replace('<dd>06:00</dd><dd>23:58</dd>', ''))
        : response,
    (url, response, body) =>
      url.pathname === '/bis/showBusTimeTable.do' ? new Response(body, { status: 503 }) : response,
    (url, response) =>
      url.pathname === '/bis/showBusTimeTable.do'
        ? new Response(null, { status: 302, headers: { Location: 'https://example.test/' } })
        : response,
    (url, response) => (url.pathname === '/bis/showBusTimeTable.do' ? new Response('a'.repeat(256_001)) : response),
  ];
  for (const [index, rewrite] of cases.entries()) {
    await assert.rejects(collectCityBuses(NOW, bis(rewrite).read), `case ${index}`);
  }
});

test('rejects a malformed slot, but permits an empty special day and unusual legitimate departure times', async () => {
  const service = bis((url, response) => {
    if (url.pathname !== '/bis/showBusTimeTable.do') return response;
    const route = [...OTHER.keys()]
      .flatMap(routes)
      .find(
        (value) =>
          value.ROUTE_NAME === url.searchParams.get('routeName') &&
          value.ST_STOP_NAME === url.searchParams.get('stName') &&
          value.ED_STOP_NAME === url.searchParams.get('edName'),
      );
    assert.ok(route);
    return new Response(
      html({ ...route, ROUTE_EXPLAIN: url.searchParams.get('routeExplain') }, [
        ['00:05', '03:40', '23:59'],
        [],
        [],
        [],
      ]),
    );
  });
  const result = await collectCityBuses(NOW, service.read);
  assert.deepEqual(result[0].records[0].departInfo, ['00:05', '03:40', '23:59']);
  assert.deepEqual(result[0].records[3].departInfo, []);
});
