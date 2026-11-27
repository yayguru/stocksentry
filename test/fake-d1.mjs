// D1-compatible adapter over node:sqlite for tests.
import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
export function fakeD1() {
  const db = new DatabaseSync(':memory:');
  db.exec(fs.readFileSync(new URL('../schema.sql', import.meta.url), 'utf8'));
  const prep = (sql) => {
    const mk = (args) => ({
      bind: (...a) => mk(a),
      first: async () => db.prepare(sql).get(...args) ?? null,
      all: async () => ({ results: db.prepare(sql).all(...args) }),
      run: async () => db.prepare(sql).run(...args),
    });
    return mk([]);
  };
  return { prepare: prep, batch: async (stmts) => Promise.all(stmts.map((s) => s.run())) };
}
