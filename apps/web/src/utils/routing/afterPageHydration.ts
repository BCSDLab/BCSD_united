type IdleScheduler = (run: () => void) => () => void;

const browserIdle: IdleScheduler = (run) => {
  if (typeof window.requestIdleCallback === 'function') {
    const handle = window.requestIdleCallback(run, { timeout: 2000 });

    return () => window.cancelIdleCallback(handle);
  }
  const handle = window.setTimeout(run, 50);

  return () => window.clearTimeout(handle);
};

/**
 * 인증 가드처럼 페이지보다 먼저 하이드레이션되는 컴포넌트가 화면을 바꿀 때 쓴다.
 * 지연 로드되는 페이지 청크를 받기 전이나 그 페이지를 하이드레이션하는 도중에 이동하면,
 * React가 서버 HTML을 새 화면으로 맞추지 못해 하이드레이션 오류(#418)를 낸다.
 * 페이지 청크가 준비되고 브라우저가 한가해진 뒤(하이드레이션 작업이 끝난 뒤) `run`을 실행한다.
 * 반환한 함수를 부르면 아직 실행하지 않은 `run`을 취소한다.
 */
export function afterPageHydration(
  pageChunk: Promise<void> | undefined,
  run: () => void,
  idle: IdleScheduler = browserIdle,
): () => void {
  let cancelled = false;
  let cancelIdle: (() => void) | undefined;
  const schedule = () => {
    if (!cancelled) cancelIdle = idle(() => !cancelled && run());
  };
  // 청크를 받지 못해도 가드는 동작해야 한다. 실패한 청크는 라우터가 오류 화면으로 처리한다.
  Promise.resolve(pageChunk).then(schedule, schedule);

  return () => {
    cancelled = true;
    cancelIdle?.();
  };
}
