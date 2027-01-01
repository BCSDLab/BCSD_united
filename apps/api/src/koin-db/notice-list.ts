const freshForMs = 150_000;
const dateTime = /^\d{4}-\d\d-\d\d \d\d:\d\d:\d\d$/;

function parameters(url: URL): { boardId: number; page: number; limit: number } | null {
  if (
    url.pathname !== '/articles' ||
    !/^\?(?:[A-Za-z]{1,7}=[1-9]\d{0,9}&){0,2}[A-Za-z]{1,7}=[1-9]\d{0,9}$/.test(url.search) ||
    url.searchParams.size < 1 ||
    url.searchParams.size > 3
  )
    return null;
  const board = url.searchParams.get('boardId');
  const page = url.searchParams.get('page');
  const limit = url.searchParams.get('limit');
  if (
    !board ||
    !/^(?:4|5|6|7|8|9|12|13)$/.test(board) ||
    url.searchParams.size !== 1 + Number(page !== null) + Number(limit !== null)
  )
    return null;
  const boardId = Number(board);
  const pageNumber = page === null ? 1 : Number(page);
  const pageLimit = limit === null ? 10 : Number(limit);
  return pageNumber <= 2_147_483_647 && pageLimit <= 50 ? { boardId, page: pageNumber, limit: pageLimit } : null;
}

function validArticle(row: Record<string, unknown>): boolean {
  return (
    typeof row.registered_at === 'string' &&
    dateTime.test(row.registered_at) &&
    typeof row.updated_at === 'string' &&
    dateTime.test(row.updated_at) &&
    Number.isSafeInteger(Number(row.hit) + Number(row.portal_hit))
  );
}

/** Return null to preserve Java's behavior whenever the D1 snapshot cannot prove equivalence. */
export async function readNoticeList(db: D1Database, url: URL, now: number): Promise<Response | null> {
  const input = parameters(url);
  if (!input || !Number.isFinite(now)) return null;
  const { boardId, page, limit } = input;
  const filter = boardId === 4 ? 'is_notice = 1' : 'board_id = ?';
  const values = boardId === 4 ? [] : [boardId];
  try {
    // D1 batches execute in one SQLite transaction: freshness, count and page use one snapshot.
    const [stateResult, countResult, pageResult] = await db.batch<Record<string, unknown>>([
      db.prepare('SELECT synced_at, revision, ready FROM notice_sync WHERE id = 1'),
      db.prepare('SELECT total FROM notice_counts WHERE board_id = ?').bind(boardId),
      db
        .prepare(`SELECT id, board_id, title, author, hit, portal_hit, registered_at, updated_at
        FROM notice_articles WHERE is_deleted = 0 AND ${filter}
        ORDER BY registered_at DESC, id DESC LIMIT ? OFFSET ?`)
        .bind(...values, limit, (page - 1) * limit),
    ]);
    if (!stateResult?.success || !countResult?.success || !pageResult?.success) return null;
    const state = stateResult.results?.[0];
    const count = countResult.results?.[0]?.total;
    const rows = pageResult.results;
    if (
      state?.ready !== 1 ||
      !Number.isSafeInteger(state.revision) ||
      Number(state.revision) < 1 ||
      !Number.isSafeInteger(state.synced_at) ||
      now - Number(state.synced_at) < 0 ||
      now - Number(state.synced_at) > freshForMs ||
      !Number.isSafeInteger(count) ||
      Number(count) < 0 ||
      !Array.isArray(rows)
    )
      return null;
    const total = Number(count);
    const totalPage = Math.ceil(total / limit);
    // Java clamps the requested page by its all-article count, not this filtered count.
    // D1 intentionally holds only notices, so a page past the filtered end is ambiguous.
    if (page > Math.max(1, totalPage) || rows.length !== Math.min(limit, Math.max(0, total - (page - 1) * limit)))
      return null;
    if (rows.some((row) => !validArticle(row))) return null;
    return Response.json(
      {
        articles: rows.map((row) => ({
          id: row.id,
          board_id: row.board_id,
          title: row.title,
          author: row.author,
          hit: Number(row.hit) + Number(row.portal_hit),
          registered_at: (row.registered_at as string).slice(0, 10),
          updated_at: row.updated_at,
          is_reported: false,
        })),
        total_count: total,
        current_count: rows.length,
        total_page: totalPage,
        current_page: page,
      },
      { headers: { 'X-Koin-Source': 'd1' } },
    );
  } catch {
    return null;
  }
}
