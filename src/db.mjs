// The same four calls on a local SQLite file and on Cloudflare D1.
export function d1(db) {
  return {
    all: async (sql, ...p) => (await db.prepare(sql).bind(...p).all()).results,
    batch: async (list) => { await db.batch(list.map(([sql, ...p]) => db.prepare(sql).bind(...p))); },
  };
}

export async function local(path = ':memory:') {
  const { DatabaseSync } = await import('node:sqlite');
  const { readFileSync, existsSync } = await import('node:fs');
  const fresh = path === ':memory:' || !existsSync(path);
  const db = new DatabaseSync(path);
  db.exec('PRAGMA busy_timeout = 3000');
  if (fresh) for (const f of ['01_tables', '02_unified', '03_seed']) db.exec(readFileSync(new URL(`../sql/${f}.sql`, import.meta.url), 'utf8'));
  return {
    all: async (sql, ...p) => db.prepare(sql).all(...p).map((r) => ({ ...r })),
    batch: async (list) => {
      db.exec('BEGIN IMMEDIATE');
      try { for (const [sql, ...p] of list) db.prepare(sql).run(...p); db.exec('COMMIT'); } catch (e) { db.exec('ROLLBACK'); throw e; }
    },
  };
}
