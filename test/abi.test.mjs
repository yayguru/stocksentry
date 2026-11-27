import test from 'node:test';
import assert from 'node:assert/strict';
import { keccak_256 } from '@noble/hashes/sha3.js';
import { SEL, TOPIC, decodeRoundData, decodeUintArray, decodeString, wadToNumber, corporateActionIdFromUri, decodeMultiplierUpdated } from '../src/abi.js';
const k = (s) => '0x' + Buffer.from(keccak_256(new TextEncoder().encode(s))).toString('hex');

test('selectors are keccak256 of their signatures', () => {
  const sig = { latestRoundData: 'latestRoundData()', decimals: 'decimals()', description: 'description()', totalSupply: 'totalSupply()', uiMultiplier: 'uiMultiplier()', newUIMultiplier: 'newUIMultiplier()', effectiveAt: 'effectiveAt()', pausedFeatures: 'pausedFeatures()' };
  for (const [n, s] of Object.entries(sig)) assert.equal(SEL[n], k(s).slice(0, 10), n);
  assert.equal(TOPIC.Announcement, k('Announcement(address,string,string,string)'));
  assert.equal(TOPIC.UIMultiplierUpdated, k('UIMultiplierUpdated(uint256,uint256,uint256)'));
});

test('decodes a real ANTc latestRoundData response from Base mainnet', () => {
  // Captured 2026-11-27 from feed 0xeEDc7412E991a3F2BD693eb2aC7fB0F27d4660dA
  const hex = '0x000000000000000000000000000000000000000000000001000000000000038700000000000000000000000000000000000000000000000000000001fd155140000000000000000000000000000000000000000000000000000000006b0975ab000000000000000000000000000000000000000000000000000000006b0975b90000000000000000000000000000000000000000000000010000000000000387';
  const r = decodeRoundData(hex);
  assert.equal(Number(r.answer) / 1e8, 85.41);
  assert.equal(new Date(r.updatedAt * 1000).toISOString(), '2026-11-27T12:21:13.000Z');
});

test('decodes dynamic uint arrays and strings', () => {
  assert.deepEqual(decodeUintArray('0x' + '20'.padStart(64, '0') + '0'.padStart(64, '0')), []);
  assert.deepEqual(decodeUintArray('0x' + '20'.padStart(64, '0') + '2'.padStart(64, '0') + '1'.padStart(64, '0') + '2'.padStart(64, '0')), [1, 2]);
  const desc = '0x00000000000000000000000000000000000000000000000000000000000000200000000000000000000000000000000000000000000000000000000000000012436f696e6261736520414e54202f205553440000000000000000000000000000';
  assert.equal(decodeString(desc), 'Coinbase ANT / USD');
});

test('WAD multiplier and corporate-action UUID parsing', () => {
  assert.equal(wadToNumber(10n ** 18n), 1);
  assert.equal(wadToNumber(8n * 10n ** 18n), 8);
  assert.equal(corporateActionIdFromUri('https://api.coinbase.com/v1/tokenized-stocks/corporate-actions/e82812a6-0b24-41c4-8ed1-322d1b466d33'), 'e82812a6-0b24-41c4-8ed1-322d1b466d33');
  assert.equal(corporateActionIdFromUri('2097'), null);
  const w = (n) => n.toString(16).padStart(64, '0');
  const ev = decodeMultiplierUpdated({ data: '0x' + w(10n ** 18n) + w(2n * 10n ** 18n) + w(1767225600n) });
  assert.deepEqual(ev, { oldMultiplier: 1, newMultiplier: 2, effectiveAt: 1767225600 });
});

test('aggregate3 encoding round-trips through a hand-built response', async () => {
  const { encodeAggregate3, decodeAggregate3 } = await import('../src/abi.js');
  const enc = encodeAggregate3([['0xeEDc7412E991a3F2BD693eb2aC7fB0F27d4660dA', '0x313ce567']]);
  assert.equal(enc.slice(0, 10), '0x82ad56cb');
  assert.equal((enc.length - 10) / 2, 32 * 2 + 32 + 160);
  // (bool,bytes)[] with one element: success=true, data = uint 8
  const w = (n) => n.toString(16).padStart(64, '0');
  const resp = '0x' + w(32) + w(1) + w(32) + w(1) + w(64) + w(32) + w(8);
  assert.deepEqual(decodeAggregate3(resp), ['0x' + w(8)]);
});
