// Thin D1 wrapper. Also works with an in-memory fake for tests (test/fake-d1.mjs).
export class Store {
  constructor(db) { this.db = db; }
  async get(k, fallback = null) {
    const r = await this.db.prepare('SELECT v FROM kv WHERE k = ?').bind(k).first();
    return r ? JSON.parse(r.v) : fallback;
  }
  async put(k, v) {
    await this.db.prepare('INSERT INTO kv (k, v, updated_at) VALUES (?, ?, ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v, updated_at = excluded.updated_at')
      .bind(k, JSON.stringify(v), Date.now()).run();
  }
  async addEvents(events) {
    if (!events.length) return;
    const st = this.db.prepare('INSERT INTO events (at, type, symbol, address, severity, data) VALUES (?, ?, ?, ?, ?, ?)');
    await this.db.batch(events.map((e) => st.bind(e.at, e.type, e.symbol ?? null, e.address ?? null, e.severity, JSON.stringify(e))));
  }
  async events({ since = null, type = null, limit = 100 } = {}) {
    let q = 'SELECT data FROM events WHERE 1=1';
    const b = [];
    if (since) { q += ' AND at >= ?'; b.push(since); }
    if (type) { q += ' AND type = ?'; b.push(type); }
    q += ' ORDER BY id DESC LIMIT ?'; b.push(limit);
    const r = await this.db.prepare(q).bind(...b).all();
    return (r.results || []).map((x) => JSON.parse(x.data));
  }
  async addFlows(rows) {
    if (!rows.length) return;
    const st = this.db.prepare('INSERT OR IGNORE INTO flows (tx, log_index, address, symbol, kind, amount, block, ts) VALUES (?, ?, ?, ?, ?, ?, ?, ?)');
    for (let i = 0; i < rows.length; i += 50)
      await this.db.batch(rows.slice(i, i + 50).map((r) => st.bind(r.tx, r.logIndex, r.address, r.symbol, r.kind, r.amount, r.block, r.ts)));
  }
  async flowsSince(ts) {
    const r = await this.db.prepare('SELECT symbol, kind, amount, tx, block, ts FROM flows WHERE ts >= ? ORDER BY ts DESC').bind(ts).all();
    return r.results || [];
  }
  async prune(nowS) {
    await this.db.prepare('DELETE FROM flows WHERE ts < ?').bind(nowS - 8 * 86400).run();
  }
  async subscribers() {
    const r = await this.db.prepare('SELECT * FROM subscribers').all();
    return (r.results || []).map((s) => ({ ...s, symbols: JSON.parse(s.symbols) }));
  }
  async addSubscriber(s) {
    await this.db.prepare('INSERT INTO subscribers (id, url, symbols, min_severity, created_at) VALUES (?, ?, ?, ?, ?)')
      .bind(s.id, s.url, JSON.stringify(s.symbols), s.minSeverity, Date.now()).run();
  }
  async removeSubscriber(id) {
    await this.db.prepare('DELETE FROM subscribers WHERE id = ?').bind(id).run();
  }
}
