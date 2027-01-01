import { Rejected } from './source.ts';
import type { Receipt, Snapshot } from './delivery.ts';

const BOARDS = new Set([5, 6, 7, 8, 12, 13]);
const PORTAL_BOARDS: Record<number, number> = { 5: 14, 6: 15, 7: 16, 12: 151, 13: 21 };
const ORIGIN = 'https://koin-notice-batch.bcsdlab.workers.dev';
const DAY = 86_400_000;
const HOUR = 3_600_000;
const HASH = /^[a-f0-9]{64}$/;
const JOB_FILE =
  /^https:\/\/job\.koreatech\.ac\.kr\/App\/System\/Common\/DownLoadAction\.aspx\?fN=[A-Za-z0-9%._~+=-]{1,2000}$/;
const DATE = /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d$/;

function invalid(): never {
  throw new Rejected('Invalid notice snapshot');
}

function keys(value: unknown, expected: string[]): value is Record<string, unknown> {
  return (
    value !== null &&
    typeof value === 'object' &&
    !Array.isArray(value) &&
    Object.keys(value).length === expected.length &&
    expected.every((key) => Object.hasOwn(value, key))
  );
}

function integer(value: unknown, positive = false): value is number {
  return Number.isInteger(value) && typeof value === 'number' && value >= (positive ? 1 : 0) && value <= 2147483647;
}

function text(value: unknown, max: number): value is string {
  return typeof value === 'string' && value.trim().length > 0 && value.length <= max;
}

function posts(value: unknown, max: number): number[] {
  if (
    !Array.isArray(value) ||
    value.length > max ||
    value.some((post) => !integer(post, true)) ||
    new Set(value).size !== value.length
  )
    invalid();
  return value;
}

function board(value: unknown): number {
  if (!integer(value, true) || !BOARDS.has(value)) invalid();
  return value;
}

function articleDate(value: unknown): { stored: string; epoch: number } {
  if (typeof value !== 'string' || !DATE.test(value)) invalid();
  const epoch = Date.parse(`${value}+09:00`);
  if (!Number.isFinite(epoch) || new Date(epoch + 9 * HOUR).toISOString().slice(0, 19) !== value) invalid();
  return { stored: value.replace('T', ' '), epoch };
}

function validatedRows(snapshot: Snapshot) {
  const boardId = board(snapshot.boardId);
  const now = Date.now();
  if (
    !Number.isSafeInteger(snapshot.observedAt) ||
    snapshot.observedAt < now - HOUR ||
    snapshot.observedAt > now + 60_000
  )
    invalid();
  if (
    !Array.isArray(snapshot.articles) ||
    snapshot.articles.length > 100 ||
    (!snapshot.articles.length && boardId !== 8)
  )
    invalid();
  const withdrawn = posts(snapshot.withdrawn, 100);
  const seen = new Set(withdrawn);
  const rows = snapshot.articles.map((article) => {
    if (
      !keys(article, ['post', 'title', 'author', 'hit', 'registeredAt', 'contentSha256', 'attachments']) ||
      !integer(article.post, true) ||
      seen.has(article.post) ||
      !text(article.title, 255) ||
      !text(article.author, 50) ||
      !integer(article.hit) ||
      typeof article.contentSha256 !== 'string' ||
      !HASH.test(article.contentSha256) ||
      !Array.isArray(article.attachments) ||
      article.attachments.length > 50
    )
      invalid();
    seen.add(article.post);
    const registered = articleDate(article.registeredAt);
    const hashes = new Set<string>();
    const attachments = article.attachments.map((file) => {
      if (
        !keys(file, ['name', 'url', 'sha256']) ||
        !text(file.name, 1024) ||
        !text(file.url, 2048) ||
        typeof file.sha256 !== 'string' ||
        !HASH.test(file.sha256) ||
        hashes.has(file.sha256)
      )
        invalid();
      const validUrl =
        boardId === 8
          ? JOB_FILE.test(file.url)
          : new RegExp(
              `^https://portal\\.koreatech\\.ac\\.kr/ctt/bb/bulletin\\?b=${PORTAL_BOARDS[boardId]}&p=${article.post}&a=fd&fs=[1-9][0-9]*$`,
            ).test(file.url);
      if (!validUrl) invalid();
      hashes.add(file.sha256);
      return { sha256: file.sha256, name: file.name, url: file.url };
    });
    attachments.sort((a, b) => a.sha256.localeCompare(b.sha256));
    return {
      post: article.post,
      title: article.title,
      author: article.author,
      portalHit: article.hit,
      registeredAt: registered.stored,
      content: `${ORIGIN}/articles/content/board_${boardId}/${article.contentSha256}.txt`,
      url:
        boardId === 8
          ? `https://job.koreatech.ac.kr/Community/Notice/NoticeView.aspx?nnum=${article.post}`
          : `https://portal.koreatech.ac.kr/ctt/bb/bulletin?b=${PORTAL_BOARDS[boardId]}&ls=60&ln=1&dm=r&p=${article.post}`,
      attachments,
      recent: Number(registered.epoch >= snapshot.observedAt - DAY && registered.epoch <= snapshot.observedAt + 60_000),
    };
  });
  rows.sort((a, b) => a.post - b.post);
  return { boardId, observedAt: snapshot.observedAt, rows, withdrawn: [...withdrawn].sort((a, b) => a - b) };
}

const RECEIPT = `SELECT accepted,withdrawn_count AS withdrawn,
  (SELECT json_group_array(json_object('post',post,'id',article_id)) FROM
    (SELECT post,article_id FROM notice_commit_created WHERE board_id=?1 AND observed_at=?2 AND recent=1 ORDER BY position)) AS created
  FROM notice_commits WHERE board_id=?1 AND observed_at=?2`;

type StoredReceipt = { accepted: number; withdrawn: number; created: string };

async function receipt(db: D1Database, boardId: number, observedAt: number): Promise<Receipt> {
  const row = await db.prepare(RECEIPT).bind(boardId, observedAt).first<StoredReceipt>();
  if (!row) throw new Error('Committed notice receipt unavailable');
  return { boardId, accepted: row.accepted, withdrawn: row.withdrawn, created: JSON.parse(row.created) };
}

/** Commit a validated board snapshot in one D1 transaction, including notification eligibility. */
export async function commitNotices(db: D1Database, snapshot: Snapshot): Promise<Receipt> {
  const input = validatedRows(snapshot);
  const { boardId, observedAt, rows, withdrawn } = input;
  const inputJson = JSON.stringify(rows);
  const withdrawnJson = JSON.stringify(withdrawn);
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify(input)));
  const fingerprint = Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  const previous = await db
    .prepare('SELECT fingerprint FROM notice_commits WHERE board_id=? AND observed_at=?')
    .bind(boardId, observedAt)
    .first<{ fingerprint: string }>();
  if (previous) {
    if (previous.fingerprint !== fingerprint) invalid();
    return receipt(db, boardId, observedAt);
  }
  const updatedAt = new Date(observedAt + 9 * HOUR).toISOString().slice(0, 19).replace('T', ' ');
  const notice = Number(boardId !== 13);
  const statements = [
    db
      .prepare(`INSERT INTO notice_commits(board_id,observed_at,fingerprint,accepted,withdrawn_posts,withdrawn_count)
      SELECT ?1,?2,?3,?4,?5,count(a.id) FROM json_each(?5) w
      LEFT JOIN notice_articles a ON a.board_id=?1 AND a.post=w.value AND a.is_deleted=0`)
      .bind(boardId, observedAt, fingerprint, rows.length, withdrawnJson),
    db
      .prepare(`INSERT INTO notice_commit_created(board_id,observed_at,post,article_id,position,recent)
      SELECT ?1,?2,p.value->>'post',m.last_id+row_number() OVER (ORDER BY CAST(p.key AS INTEGER)),
        CAST(p.key AS INTEGER),p.value->>'recent'
      FROM json_each(?3) p CROSS JOIN
        (SELECT max(999999999,coalesce(max(id),0)) AS last_id FROM notice_articles) m
      WHERE NOT EXISTS (SELECT 1 FROM notice_articles a WHERE a.board_id=?1 AND a.post=p.value->>'post')`)
      .bind(boardId, observedAt, inputJson),
    db
      .prepare(`INSERT INTO notice_articles(id,board_id,post,title,author,hit,portal_hit,registered_at,
      updated_at,is_deleted,is_notice,content,url,attachments,revision)
      SELECT c.article_id,?1,c.post,p.value->>'title',p.value->>'author',0,p.value->>'portalHit',
        p.value->>'registeredAt',?3,0,?4,p.value->>'content',p.value->>'url',p.value->>'attachments',?2
      FROM json_each(?5) p JOIN notice_commit_created c ON c.board_id=?1 AND c.observed_at=?2
        AND c.post=p.value->>'post'`)
      .bind(boardId, observedAt, updatedAt, notice, inputJson),
    db
      .prepare(`UPDATE notice_articles AS a SET title=p.value->>'title',author=p.value->>'author',
      hit=CASE WHEN a.portal_hit=0 AND a.hit>0 AND
        (a.content IS NULL OR instr(a.content,?4)!=1) THEN max(0,a.hit-(p.value->>'portalHit')) ELSE a.hit END,
      portal_hit=p.value->>'portalHit',registered_at=p.value->>'registeredAt',
      updated_at=CASE WHEN a.title<>p.value->>'title' OR a.content IS NOT (p.value->>'content')
        OR a.is_notice<>?5 OR (a.portal_hit=0 AND a.hit>0 AND
        (a.content IS NULL OR instr(a.content,?4)!=1)) THEN ?3 ELSE a.updated_at END,
      is_notice=?5,content=p.value->>'content',url=p.value->>'url',attachments=p.value->>'attachments',revision=?2
      FROM json_each(?6) p WHERE a.board_id=?1 AND a.post=p.value->>'post' AND a.is_deleted=0
      AND NOT EXISTS (SELECT 1 FROM notice_commit_created c WHERE c.board_id=?1 AND c.observed_at=?2 AND c.post=a.post)`)
      .bind(boardId, observedAt, updatedAt, `${ORIGIN}/articles/content/board_`, notice, inputJson),
    db
      .prepare(`UPDATE notice_articles SET is_deleted=1,updated_at=?3,revision=?2 WHERE board_id=?1
      AND is_deleted=0 AND post IN (SELECT value FROM json_each(?4))`)
      .bind(boardId, observedAt, updatedAt, withdrawnJson),
    db
      .prepare(`INSERT INTO notice_keyword_outbox(article_id,created_at)
      SELECT article_id,?2 FROM notice_commit_created WHERE board_id=?1 AND observed_at=?2 AND recent=1`)
      .bind(boardId, observedAt),
    db.prepare(RECEIPT).bind(boardId, observedAt),
  ];
  try {
    const results = await db.batch(statements);
    const row = results.at(-1)?.results?.[0] as StoredReceipt | undefined;
    if (!row) throw new Error('Committed notice receipt unavailable');
    return { boardId, accepted: row.accepted, withdrawn: row.withdrawn, created: JSON.parse(row.created) };
  } catch (error) {
    // A simultaneous retry can lose the unique-key race after its first read.
    const winner = await db
      .prepare('SELECT fingerprint FROM notice_commits WHERE board_id=? AND observed_at=?')
      .bind(boardId, observedAt)
      .first<{ fingerprint: string }>();
    if (winner?.fingerprint === fingerprint) return receipt(db, boardId, observedAt);
    throw error;
  }
}

/** Check the recent board window, then a rotating older window in KST. */
export async function noticeCandidates(
  db: D1Database,
  boardId: number,
  current: number[],
  now: number,
): Promise<number[]> {
  board(boardId);
  const present = new Set(posts(current, 100));
  if (!present.size && boardId !== 8) invalid();
  if (!Number.isSafeInteger(now)) invalid();
  const day = ((Math.floor((now + 9 * HOUR) / DAY) % 30) + 30) % 30;
  const query = `SELECT post FROM notice_articles WHERE board_id=?1 AND is_deleted=0
    ${boardId === 8 ? "AND registered_at >= '2026-09-28 00:00:00'" : ''}
    ORDER BY post DESC LIMIT ?2 OFFSET ?3`;
  const [recent, older] = await db.batch<{ post: number }>([
    db.prepare(query).bind(boardId, 120, 0),
    db.prepare(query).bind(boardId, 60, 120 + day * 60),
  ]);
  const result: number[] = [];
  const seen = new Set<number>();
  const collect = (rows: { post: number }[], target: number) => {
    for (const { post } of rows) {
      if (result.length >= target) break;
      if (!present.has(post) && !seen.has(post)) {
        result.push(post);
        seen.add(post);
      }
    }
  };
  collect(recent.results, 40);
  collect(older.results, 60);
  collect(recent.results, 60);
  return result;
}
