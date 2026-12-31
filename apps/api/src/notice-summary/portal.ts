const BASE = 'https://portal.koreatech.ac.kr';
// 151·21은 익명 목록 대신 로그인 안내가 돌아오므로 공개 게시판만 조회한다.
const BOARD: Readonly<Record<number, number>> = { 5: 14, 6: 15, 7: 16 };

export const isPortalBoard = (boardId: number): boolean =>
  Number.isSafeInteger(boardId) && Object.hasOwn(BOARD, boardId);

const positive = (value: string | null): number | null => {
  if (!value || !/^[1-9]\d*$/.test(value)) return null;
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : null;
};

/** KOIN v2의 원본 링크만 게시판별 아우누리 글 번호로 연결한다. */
export function portalPostNumber(boardId: number, url: unknown): number | null {
  if (!isPortalBoard(boardId) || typeof url !== 'string' || !url.startsWith(`${BASE}/ctt/bb/bulletin?`)) return null;
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return null;
  }
  if (
    parsed.origin !== BASE ||
    parsed.username ||
    parsed.password ||
    parsed.pathname !== '/ctt/bb/bulletin' ||
    parsed.hash ||
    parsed.searchParams.size < 3 ||
    [...parsed.searchParams.keys()].some(
      (key) => !['b', 'p', 'dm', 'ls', 'ln'].includes(key) || parsed.searchParams.getAll(key).length !== 1,
    ) ||
    parsed.searchParams.get('b') !== String(BOARD[boardId]) ||
    parsed.searchParams.get('dm') !== 'r' ||
    (parsed.searchParams.has('ls') && positive(parsed.searchParams.get('ls')) === null) ||
    (parsed.searchParams.has('ln') && positive(parsed.searchParams.get('ln')) === null)
  )
    return null;
  return positive(parsed.searchParams.get('p'));
}
