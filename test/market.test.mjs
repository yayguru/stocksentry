import test from 'node:test';
import assert from 'node:assert/strict';
import { feedWindowOpen, regularSessionOpen, openSecondsBetween, marketState } from '../src/market.js';
const t = (iso) => Date.parse(iso) / 1000;

test('24/5 window: Sunday 20:00 ET opens, Friday 20:00 ET closes', () => {
  assert.equal(feedWindowOpen(t('2026-11-29T00:59:00Z')), false); // Sat 19:59 ET
  assert.equal(feedWindowOpen(t('2026-11-30T00:30:00Z')), false); // Sun 19:30 ET
  assert.equal(feedWindowOpen(t('2026-11-30T01:00:00Z')), true);  // Sun 20:00 ET
  assert.equal(feedWindowOpen(t('2026-11-28T00:59:00Z')), true);  // Fri 19:59 ET
  assert.equal(feedWindowOpen(t('2026-11-28T01:01:00Z')), false); // Fri 20:01 ET
});

test('NYSE holidays and early closes (Thanksgiving 2026)', () => {
  assert.equal(feedWindowOpen(t('2026-11-26T17:00:00Z')), false); // Thanksgiving
  assert.equal(regularSessionOpen(t('2026-11-27T17:30:00Z')), true); // 12:30 ET
  assert.equal(regularSessionOpen(t('2026-11-27T18:30:00Z')), false); // 13:30 ET early close
  assert.equal(marketState(t('2026-11-27T12:00:00Z')).earlyClose, true);
});

test('open-seconds age ignores the weekend', () => {
  // Fri 19:00 ET -> Mon 09:00 ET: only Fri 19-20 (1h) + Sun 20:00-Mon 09:00 (13h) are open.
  const s = openSecondsBetween(t('2026-12-05T00:00:00Z'), t('2026-12-07T14:00:00Z'));
  assert.equal(s, 14 * 3600);
});
