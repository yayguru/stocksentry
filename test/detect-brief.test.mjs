import test from 'node:test';
import assert from 'node:assert/strict';
import { diffSnapshots, severity } from '../src/detect.js';
import { aggregateFlows } from '../src/flows.js';
import { grounded, renderBrief, buildFacts } from '../src/brief.js';
import { answer, findToken, intent } from '../src/ask.js';
const now = Date.parse('2026-11-27T12:40:00Z') / 1000;
const rec = (o) => ({ symbol: 'NVDAc', name: 'NVIDIA', supply: 100, multiplier: 1, nav: 150, effectiveAt: 0, newMultiplier: 1, paused: [], level: 'OK_TO_PRICE', ...o });

test('first run is a silent baseline', () => {
  assert.deepEqual(diffSnapshots({}, { a: rec() }, now), []);
});

test('detects creation with notional, listing, multiplier, schedule and safety change', () => {
  const ev = diffSnapshots({ a: rec(), b: rec({ symbol: 'X' }) }, {
    a: rec({ supply: 110, multiplier: 1.0005, level: 'DO_NOT_SETTLE', effectiveAt: now + 3600, newMultiplier: 2 }),
    b: rec({ symbol: 'X', supply: 90 }),
    c: rec({ symbol: 'NEWc', supply: 0 }),
  }, now);
  const types = ev.map((e) => e.type).sort();
  assert.deepEqual(types, ['CREATION', 'MULTIPLIER_APPLIED', 'MULTIPLIER_SCHEDULED', 'NEW_LISTING', 'REDEMPTION', 'SAFETY_CHANGED']);
  const cr = ev.find((e) => e.type === 'CREATION');
  assert.equal(cr.notionalUsd, 1500);
  assert.equal(severity(ev.find((e) => e.type === 'SAFETY_CHANGED')), 'high');
});

test('aggregates AP flows and values them only where a NAV exists', () => {
  const f = aggregateFlows([{ symbol: 'ANTc', kind: 'mint', amount: 18 }, { symbol: 'ANTc', kind: 'burn', amount: 23 }, { symbol: 'RKTc', kind: 'mint', amount: 5 }], { ANTc: 85.41 });
  const ant = f.find((x) => x.symbol === 'ANTc');
  assert.equal(ant.net, -5);
  assert.equal(ant.netUsd, -427.05);
  assert.equal(f.find((x) => x.symbol === 'RKTc').netUsd, null);
});

test('LLM guard rejects invented numbers', () => {
  const src = 'NVDAc net +3 tokens ($459), 2 mints / 1 burns.';
  assert.equal(grounded('NVDAc saw net creations of 3 tokens worth $459.', src), true);
  assert.equal(grounded('NVDAc saw net creations of 3 tokens worth $460 and may rise 5%.', src), false);
});

test('brief renders from facts only', () => {
  const tokens = [{ symbol: 'ANTc', name: 'Anthropic', contract_address: '0x1', total_supply: 10, first_mint_date: '2026-11-25T00:00:00Z' }, { symbol: 'ZZc', name: 'Z', contract_address: '0x2' }];
  const verdicts = [{ symbol: 'ANTc', address: '0x1', level: 'OK_TO_PRICE', price: 85.41, checks: [] }];
  const facts = buildFacts({ tokens, verdicts, flows: [], events: [], nowS: now });
  const b = renderBrief(facts);
  assert.match(b, /2 Coinbase tokenized stocks listed by the API, 1 with supply/);
  assert.match(b, /\$854/);
  assert.match(b, /First minted in the last 7 days: ANTc/);
});

test('ask routes intents and finds tickers', () => {
  const tokens = [{ symbol: 'NVDAc', name: 'NVIDIA Corporation', contract_address: '0xa', multiplier: 1.0005 }, { symbol: 'TSLAc', name: 'Tesla, Inc.', contract_address: '0xb', multiplier: 1 }];
  assert.equal(findToken('Is NVDA safe to price?', tokens).symbol, 'NVDAc');
  assert.equal(findToken('what about tesla flows', tokens).symbol, 'TSLAc');
  assert.equal(intent('biggest redemptions today'), 'flows');
  const verdicts = [{ symbol: 'NVDAc', address: '0xa', level: 'OK_TO_PRICE', price: 152.93, priceUpdatedAt: 'x', checks: [{ id: 'heartbeat', status: 'ok', detail: '' }] }];
  const r = answer('Is NVDAc safe to price right now?', { tokens, verdicts, flows: [], events: [], brief: null });
  assert.match(r.text, /NVDAc: OK_TO_PRICE at 152.93/);
});
