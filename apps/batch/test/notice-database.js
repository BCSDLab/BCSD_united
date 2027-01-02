import { readFileSync, readdirSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export function fixture(t) {
  const sql = new DatabaseSync(':memory:');
  t.after(() => sql.close());
  const dir = new URL('../../api/drizzle/', import.meta.url);
  for (const migration of readdirSync(dir)
    .sort()
    .filter((name) => /^00(?:0[6-9]|1[0-7])_.*\.sql$/.test(name))) {
    sql.exec(readFileSync(new URL(migration, dir), 'utf8'));
  }
  const prepare = (query, args = []) => {
    const stmt = sql.prepare(query);
    const execute = () => ({
      success: true,
      results: stmt.all(...args),
      meta: { changes: sql.prepare('SELECT changes() n').get().n },
    });
    return {
      bind: (...values) => prepare(query, values),
      all: execute,
      run: execute,
      first: (column) => {
        const result = stmt.get(...args);
        return (column ? result?.[column] : result) ?? null;
      },
    };
  };
  const db = {
    prepare,
    async batch(statements) {
      sql.exec('BEGIN');
      try {
        const results = statements.map((stmt) => stmt.all());
        sql.exec('COMMIT');
        return results;
      } catch (error) {
        sql.exec('ROLLBACK');
        throw error;
      }
    },
  };
  const one = (query, ...args) => sql.prepare(query).get(...args);
  const all = (query, ...args) => sql.prepare(query).all(...args);
  const own = () =>
    sql.exec(
      `INSERT INTO notice_counts SELECT id,(SELECT count(*) FROM notice_articles a WHERE a.is_deleted=0 AND (a.board_id=idlist.id OR (idlist.id=4 AND a.is_notice=1))) FROM (SELECT value AS id FROM json_each('[4,5,6,7,8,9,12,13]')) idlist; UPDATE notice_sync SET owner='d1',ready=1 WHERE id=1`,
    );
  return { sql, db, one, all, own };
}
