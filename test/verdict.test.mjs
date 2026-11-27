import test from 'node:test';
import assert from 'node:assert/strict';
import { priceSafety } from '../src/verdict.js';
const t = (iso) => Date.parse(iso) / 1000;
const token = { symbol: 'ANTc', contract_address: '0xb20000000000000000000016e38FD364d271Ba28', nav_price: 85.41, multiplier: 1, total_supply: 19733.59938358 };
const chain = { totalSupply: 19733.59938358, uiMultiplier: 1, newUIMultiplier: 1, effectiveAt: 0, pausedFeatures: [] };
const feed = { feed: '0xeEDc', answer: 85.41, updatedAt: t('2026-11-27T12:21:13Z') };

test('fresh feed in open window is OK_TO_PRICE', () => {
  const v = priceSafety({ token, feed, chain, nowS: t('2026-11-27T12:40:00Z') });
  assert.equal(v.level, 'OK_TO_PRICE');
  assert.ok(v.checks.every((c) => c.status === 'ok'));
});

test('same feed on Saturday is DISPLAY_ONLY, not stale', () => {
  assert.equal(priceSafety({ token, feed, chain, nowS: t('2026-11-28T15:00:00Z') }).level, 'DISPLAY_ONLY');
});

test('feed silent for >25 open hours is DO_NOT_SETTLE', () => {
  const v = priceSafety({ token, feed, chain, nowS: t('2026-12-01T12:00:00Z') });
  assert.equal(v.level, 'DO_NOT_SETTLE');
  assert.equal(v.checks.find((c) => c.id === 'heartbeat').status, 'fail');
});

test('scheduled multiplier flip within 24h blocks settlement', () => {
  const v = priceSafety({ token, feed, chain: { ...chain, newUIMultiplier: 2, effectiveAt: t('2026-11-28T00:00:00Z') }, nowS: t('2026-11-27T12:40:00Z') });
  assert.equal(v.level, 'DO_NOT_SETTLE');
  assert.match(v.checks.find((c) => c.id === 'pending_multiplier').detail, /1 -> 2/);
});

test('API vs chain NAV divergence is CAUTION', () => {
  assert.equal(priceSafety({ token: { ...token, nav_price: 90 }, feed, chain, nowS: t('2026-11-27T12:40:00Z') }).level, 'CAUTION');
});

test('paused transfers block settlement; no feed is NO_FEED', () => {
  assert.equal(priceSafety({ token, feed, chain: { ...chain, pausedFeatures: ['TRANSFER'] }, nowS: t('2026-11-27T12:40:00Z') }).level, 'DO_NOT_SETTLE');
  assert.equal(priceSafety({ token, feed: undefined, chain, nowS: t('2026-11-27T12:40:00Z') }).level, 'NO_FEED');
});
