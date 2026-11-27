// Minimal, dependency-free ABI helpers for the handful of read-only calls we make.
// Selectors are keccak256 of the signature (verified in test/abi.test.mjs).
export const SEL = {
  latestRoundData: '0xfeaf968c',
  decimals: '0x313ce567',
  description: '0x7284e416',
  totalSupply: '0x18160ddd',
  uiMultiplier: '0xa60bf13d',
  newUIMultiplier: '0xdc767007',
  effectiveAt: '0x97a4064f',
  pausedFeatures: '0xde9997e3',
  symbol: '0x95d89b41',
  name: '0x06fdde03',
};

export const TOPIC = {
  Announcement: '0xccebf8218a62875909564adef86a6f4df81503cb617221e793357d62f8e813f7',
  UIMultiplierUpdated: '0x2205df4534432b2f60654a3fdb48737ffdaf3e9edb1a498bd985bc026b15b055',
  EndAnnouncement: '0x96d64dafe2c790596430196b982ad1da3221cb3b0f4e6e2df77f2e4f71a90037',
};

export const PAUSABLE = ['TRANSFER', 'MINT', 'BURN', 'SEIZE'];

const strip = (h) => (h && h.startsWith('0x') ? h.slice(2) : h || '');

export function words(hex) {
  const s = strip(hex);
  const out = [];
  for (let i = 0; i + 64 <= s.length; i += 64) out.push(s.slice(i, i + 64));
  return out;
}

export const toBig = (w) => BigInt('0x' + (w || '0'));

export function toSigned(w) {
  const v = toBig(w);
  return v >= 1n << 255n ? v - (1n << 256n) : v;
}

export function decodeUint(hex) {
  const w = words(hex);
  if (!w.length) return null;
  return toBig(w[0]);
}

// latestRoundData() -> (uint80 roundId, int256 answer, uint256 startedAt, uint256 updatedAt, uint80 answeredInRound)
export function decodeRoundData(hex) {
  const w = words(hex);
  if (w.length < 5) return null;
  return {
    roundId: toBig(w[0]).toString(),
    answer: toSigned(w[1]),
    startedAt: Number(toBig(w[2])),
    updatedAt: Number(toBig(w[3])),
    answeredInRound: toBig(w[4]).toString(),
  };
}

// Dynamic array of uint8/enum (pausedFeatures)
export function decodeUintArray(hex) {
  const w = words(hex);
  if (w.length < 2) return [];
  const off = Number(toBig(w[0])) / 32;
  const len = Number(toBig(w[off]));
  const out = [];
  for (let i = 0; i < len; i++) out.push(Number(toBig(w[off + 1 + i])));
  return out;
}

function hexToUtf8(h) {
  const bytes = new Uint8Array(h.length / 2);
  for (let i = 0; i < bytes.length; i++) bytes[i] = parseInt(h.slice(i * 2, i * 2 + 2), 16);
  return new TextDecoder().decode(bytes);
}

export function decodeString(hex, wordOffset = 0) {
  const s = strip(hex);
  const w = words(s);
  const off = Number(toBig(w[wordOffset])) / 32;
  const len = Number(toBig(w[off]));
  return hexToUtf8(s.slice((off + 1) * 64, (off + 1) * 64 + len * 2));
}

// Announcement(address indexed caller, string id, string description, string uri)
export function decodeAnnouncement(log) {
  const caller = '0x' + strip(log.topics[1]).slice(24);
  return {
    caller,
    id: decodeString(log.data, 0),
    description: decodeString(log.data, 1),
    uri: decodeString(log.data, 2),
  };
}

// UIMultiplierUpdated(uint256 oldMultiplier, uint256 newMultiplier, uint256 effectiveAtTimestamp) (non-indexed)
export function decodeMultiplierUpdated(log) {
  const w = words(log.data);
  return {
    oldMultiplier: wadToNumber(toBig(w[0])),
    newMultiplier: wadToNumber(toBig(w[1])),
    effectiveAt: Number(toBig(w[2])),
  };
}

export const WAD = 10n ** 18n;

export function wadToNumber(v) {
  if (v == null) return null;
  const whole = v / WAD;
  const frac = v % WAD;
  return Number(whole) + Number(frac) / 1e18;
}

export function unitsToNumber(v, decimals) {
  if (v == null) return null;
  const d = 10n ** BigInt(decimals);
  return Number(v / d) + Number(v % d) / Number(d);
}

// UUID at the end of an announcement URI (docs: use the URI's UUID, not the event id)
export function corporateActionIdFromUri(uri) {
  const m = /([0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12})\/?$/i.exec(uri || '');
  return m ? m[1].toLowerCase() : null;
}

// Multicall3 aggregate3((address target, bool allowFailure, bytes callData)[]) — one eth_call for many reads.
export const MULTICALL3 = '0xcA11bde05977b3631167028862bE2a173976CA11';
const pad = (h) => h.padStart(64, '0');
const padRight = (h) => h + '0'.repeat((64 - (h.length % 64)) % 64);
export function encodeAggregate3(calls) {
  const n = calls.length;
  const tuples = calls.map(([to, data]) => {
    const d = strip(data);
    return pad(strip(to).toLowerCase()) + pad('1') + pad((96).toString(16)) + pad((d.length / 2).toString(16)) + padRight(d);
  });
  let off = n * 32;
  const offsets = [];
  for (const t of tuples) { offsets.push(pad(off.toString(16))); off += t.length / 2; }
  return '0x82ad56cb' + pad('20') + pad(n.toString(16)) + offsets.join('') + tuples.join('');
}
export function decodeAggregate3(hex) {
  const s = strip(hex);
  const word = (byteOff) => s.slice(byteOff * 2, byteOff * 2 + 64);
  const arr = Number(toBig(word(0)));
  const n = Number(toBig(word(arr)));
  const base = arr + 32;
  const out = [];
  for (let i = 0; i < n; i++) {
    const t = base + Number(toBig(word(base + i * 32)));
    const ok = toBig(word(t)) === 1n;
    const bo = t + Number(toBig(word(t + 32)));
    const len = Number(toBig(word(bo)));
    out.push(ok ? '0x' + s.slice((bo + 32) * 2, (bo + 32 + len) * 2) : null);
  }
  return out;
}
