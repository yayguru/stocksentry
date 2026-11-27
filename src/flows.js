const TRANSFER = '0xddf252ad1be2c89b69c2b068fc378daa952ba7f163c4a11628f55a4df523b3ef';
const ZERO = '0x' + '0'.repeat(64);
export const BASE_BLOCK_S = 2;

import { getLogsRange } from './sources.js';

// Mint (from 0x0) or burn (to 0x0) Transfer logs = Authorized-Participant creations / redemptions.
export async function scanMintBurn({ addresses, fromBlock, toBlock, kind, fetchImpl = fetch }) {
  const topics = kind === 'mint' ? [TRANSFER, ZERO] : [TRANSFER, null, ZERO];
  const logs = await getLogsRange({ addresses, topics, fromBlock, toBlock, fetchImpl });
  return logs.map((l) => ({ address: l.address.toLowerCase(), raw: BigInt(l.data), block: parseInt(l.blockNumber, 16), tx: l.transactionHash, logIndex: parseInt(l.logIndex, 16), kind }));
}

export function blockTime(block, head, headTs) {
  return headTs - (head - block) * BASE_BLOCK_S;
}

// Aggregate flow rows [{symbol, kind, amount, nav}] into per-token net creation stats.
export function aggregateFlows(rows, navBySymbol = {}) {
  const by = {};
  for (const r of rows) {
    const s = (by[r.symbol] ??= { symbol: r.symbol, minted: 0, burned: 0, mints: 0, burns: 0 });
    if (r.kind === 'mint') { s.minted += r.amount; s.mints++; } else { s.burned += r.amount; s.burns++; }
  }
  return Object.values(by).map((s) => {
    const net = s.minted - s.burned;
    const nav = navBySymbol[s.symbol] ?? null;
    return { ...s, net: round(net), minted: round(s.minted), burned: round(s.burned), nav, netUsd: nav == null ? null : round(net * nav, 2), grossUsd: nav == null ? null : round((s.minted + s.burned) * nav, 2) };
  }).sort((a, b) => Math.abs(b.netUsd ?? 0) - Math.abs(a.netUsd ?? 0) || Math.abs(b.net) - Math.abs(a.net));
}

const round = (x, dp = 8) => Math.round(x * 10 ** dp) / 10 ** dp;
