import assert from 'node:assert/strict';
import { test } from 'node:test';
import { afterPageHydration } from '../src/utils/routing/afterPageHydration';

function manualIdle() {
  const queued: (() => void)[] = [];
  const idle = (run: () => void) => {
    queued.push(run);

    return () => queued.splice(queued.indexOf(run), 1);
  };

  return { idle, queued, flush: () => queued.splice(0).forEach((run) => run()) };
}

test('인증 가드 이동은 페이지 청크를 받고 하이드레이션 작업이 끝난 뒤에만 실행된다', async () => {
  const { idle, queued, flush } = manualIdle();
  const { promise: chunk, resolve: releaseChunk } = Promise.withResolvers<void>();
  let navigated = 0;
  afterPageHydration(chunk, () => navigated++, idle);

  await Promise.resolve();
  assert.equal(queued.length, 0, '청크를 받기 전에는 이동을 예약하지 않는다');
  releaseChunk();
  await chunk;
  await Promise.resolve();
  assert.equal(navigated, 0, '청크를 받은 직후에도 하이드레이션이 끝나기 전에는 이동하지 않는다');
  flush();
  assert.equal(navigated, 1);
});

test('청크가 없거나 실패해도 이동하고, 취소하면 이동하지 않는다', async () => {
  const { idle, flush } = manualIdle();
  let navigated = 0;
  afterPageHydration(undefined, () => navigated++, idle);
  afterPageHydration(Promise.reject(new Error('chunk failed')), () => navigated++, idle);
  await new Promise(setImmediate);
  flush();
  assert.equal(navigated, 2);

  const pending = afterPageHydration(Promise.resolve(), () => navigated++, idle);
  await new Promise(setImmediate);
  pending();
  flush();
  const early = afterPageHydration(Promise.withResolvers<void>().promise, () => navigated++, idle);
  early();
  assert.equal(navigated, 2, '세션이 바뀌어 효과가 정리되면 예약한 이동도 버린다');
});
