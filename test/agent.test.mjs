// Full cycle against recorded-shape fixtures (no network) using a SQLite-backed D1.
import test from 'node:test';
import assert from 'node:assert/strict';
import { fakeD1 } from './fake-d1.mjs';
import { Store } from '../src/store.js';
import { runCycle } from '../src/agent.js';

const w = (n) => BigInt(n).toString(16).padStart(64, '0');
function fakeFetch(state) {
  return async (url, opts = {}) => {
    const u = String(url);
    const ok = (j) => ({ ok: true, status: 200, json: async () => j });
    if (u.startsWith('https://api.coinbase.com/v1/tokenized-stocks/nav-feeds')) return ok({ nav_feeds: [{ contract_address: '0xA', nav_feed_address: '0xF' }] });
    if (u.startsWith('https://api.coinbase.com/v1/tokenized-stocks')) return ok({ tokens: [{ contract_address: '0xA', symbol: 'ANTc', name: 'Anthropic, PBC', decimals: 8, total_supply: state.supply, multiplier: 1, nav_price: 85.41 }] });
    const body = JSON.parse(opts.body);
    if (Array.isArray(body)) return ok(body.map((c) => {
      if (c.method === 'eth_getBlockByNumber') return { id: c.id, result: { number: '0x' + (1000000).toString(16), timestamp: '0x' + state.now.toString(16) } };
      const { data: mc } = c.params[0];
      const hex = mc.slice(10);
      const word = (b) => hex.slice(b * 2, b * 2 + 64);
      const n = parseInt(word(32), 16);
      const sels = [];
      for (let i = 0; i < n; i++) { const t = 64 + parseInt(word(64 + i * 32), 16); sels.push('0x' + hex.slice((t + 128) * 2, (t + 128) * 2 + 8)); }
      const map = { '0xfeaf968c': '0x' + w(1) + w(8541000000n) + w(state.now - 60) + w(state.now - 60) + w(1), '0x313ce567': '0x' + w(8), '0x18160ddd': '0x' + w(BigInt(Math.round(state.supply * 1e8))), '0xa60bf13d': '0x' + w(10n ** 18n), '0xdc767007': '0x' + w(10n ** 18n), '0x97a4064f': '0x' + w(0), '0xde9997e3': '0x' + w(32) + w(0) };
      const rets = sels.map((sel) => map[sel].slice(2));
      // encode (bool,bytes)[]
      let off = n * 32; const offs = []; const tups = [];
      for (const r of rets) { const pr = r + '0'.repeat((64 - (r.length % 64)) % 64); const t = w(1) + w(64) + w(r.length / 2) + pr; offs.push(w(off)); off += t.length / 2; tups.push(t); }
      return { id: c.id, result: '0x' + w(32) + w(n) + offs.join('') + tups.join('') };
    }));
    if (body.method === 'eth_getLogs') return ok({ result: state.logs || [] });
    throw new Error('unexpected ' + u);
  };
}

test('two cycles: baseline then CREATION event with USD notional and brief', async () => {
  const store = new Store(fakeD1());
  const state = { supply: 100, now: Date.parse('2026-11-27T12:40:00Z') / 1000 };
  const r1 = await runCycle({ store, fetchImpl: fakeFetch(state), nowS: state.now });
  assert.equal(r1.events.length, 0);
  state.supply = 110; state.now += 300;
  const r2 = await runCycle({ store, fetchImpl: fakeFetch(state), nowS: state.now });
  const cr = r2.events.find((e) => e.type === 'CREATION');
  assert.ok(cr, 'creation detected');
  assert.equal(Math.round(cr.notionalUsd * 100) / 100, 854.1);
  const brief = await store.get('brief');
  assert.match(brief.text, /1 Coinbase tokenized stocks listed/);
  assert.equal((await store.get('verdicts'))[0].level, 'OK_TO_PRICE');
});
