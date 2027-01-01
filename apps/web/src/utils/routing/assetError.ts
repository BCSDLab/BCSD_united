// 브라우저 모듈 캐시에 남은 청크 로딩 실패는 같은 문서에서 라우터만 재시작해도 반복된다.
const MISSING_EXPORT =
  /^The requested module ['"](?:\.\/|\/assets\/)[\w.$-]+-[\w-]{8,}\.js['"] does not provide an export named /;
const PRELOAD_FAILURE =
  /^(?:Unable to preload CSS for |Failed to fetch dynamically imported module: |error loading dynamically imported module: )((?:https?:\/\/[^/]+)?\/assets\/[\w.$-]+-[\w-]{8,}\.(?:css|js))$/i;

export function isAssetLoadError(error: unknown, origin: string): boolean {
  if (!(error instanceof Error)) return false;
  if (MISSING_EXPORT.test(error.message)) return true;
  const match = PRELOAD_FAILURE.exec(error.message);

  return !!match && (match[1].startsWith('/assets/') || match[1].startsWith(`${origin}/assets/`));
}
