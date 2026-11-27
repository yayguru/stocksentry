import { MULTICALL3, encodeAggregate3, decodeAggregate3, SEL, TOPIC, decodeRoundData, decodeUint, decodeString, decodeUintArray, decodeAnnouncement, decodeMultiplierUpdated, wadToNumber, unitsToNumber, corporateActionIdFromUri, PAUSABLE } from './abi.js';

export const API = 'https://api.coinbase.com/v1/tokenized-stocks';
export const RPCS = ['https://mainnet.base.org', 'https://base-rpc.publicnode.com'];
// Public log providers: Tenderly gateway (any number of addresses, 1000-block windows) first,
// publicnode (10 addresses, 50k-block windows) as fallback.
export const LOG_RPC = 'https://base.gateway.tenderly.co';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
export const LOG_RPC_FALLBACK = 'https://base-rpc.publicnode.com';

async function postJson(url, body, fetchImpl) {
  const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) });
  const text = await r.text();
  try { return JSON.parse(text); } catch { throw new Error(`${url} HTTP ${r.status}`); }
}

// eth_getLogs over [fromBlock, toBlock] in provider-sized windows. Returns raw logs.
export async function getLogsRange({ addresses, topics, fromBlock, toBlock, fetchImpl = fetch, window = 1000 }) {
  const out = [];
  for (let a = fromBlock; a <= toBlock; a += window) {
    const b = Math.min(a + window - 1, toBlock);
    const filter = (addr) => ({ jsonrpc: '2.0', id: 1, method: 'eth_getLogs', params: [{ address: addr, fromBlock: '0x' + a.toString(16), toBlock: '0x' + b.toString(16), topics }] });
    let j = null;
    let primaryErr = '';
    for (let attempt = 0; attempt < 3; attempt++) {
      j = null;
      try { j = await postJson(LOG_RPC, filter(addresses), fetchImpl); } catch (e) { primaryErr = e.message; }
      if (j && !j.error) break;
      if (j?.error) primaryErr = `${j.error.message} ${j.error.data || ''}`.trim();
      if (!/rate|limit|429|too many/i.test(primaryErr)) break;
      await sleep(1500 * (attempt + 1));
    }
    if (j && !j.error) { out.push(...j.result); if (b < toBlock) await sleep(300); continue; }
    for (let i = 0; i < addresses.length; i += 10) {
      const k = await postJson(LOG_RPC_FALLBACK, filter(addresses.slice(i, i + 10)), fetchImpl);
      if (k.error) throw new Error(`getLogs: primary(${primaryErr.slice(0, 120)}) fallback(${k.error.message.slice(0, 60)})`);
      out.push(...k.result);
    }
  }
  return out;
}

async function getJson(url, fetchImpl = fetch) {
  const r = await fetchImpl(url, { headers: { accept: 'application/json', 'user-agent': 'stocksentry/0.1 (+github.com/yayguru/stocksentry)' } });
  if (!r.ok) throw new Error(`${url} -> HTTP ${r.status}`);
  return r.json();
}

// All tokenized-stock records, following next_page_token until exhausted (per docs).
export async function fetchAllTokens(fetchImpl = fetch) {
  const out = [];
  let token = '';
  for (let i = 0; i < 20; i++) {
    const u = new URL(API);
    u.searchParams.set('page_size', '500');
    if (token) u.searchParams.set('page_token', token);
    const j = await getJson(u.toString(), fetchImpl);
    out.push(...(j.tokens || []));
    if (!j.next_page_token) break;
    token = j.next_page_token;
  }
  return out;
}

export async function fetchNavFeeds(fetchImpl = fetch) {
  const j = await getJson(`${API}/nav-feeds`, fetchImpl);
  return j.nav_feeds || [];
}

export async function fetchCorporateAction(id, fetchImpl = fetch) {
  return getJson(`${API}/corporate-actions/${id}`, fetchImpl);
}


async function rpcBatch(calls, fetchImpl = fetch) {
  let lastErr;
  for (let attempt = 0; attempt < 3; attempt++) {
    for (const url of RPCS) {
      try {
        const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(calls) });
        if (!r.ok) throw new Error(`rpc HTTP ${r.status}`);
        const j = await r.json();
        if (!Array.isArray(j)) throw new Error(j?.error?.message || 'rpc batch rejected');
        if (j.some((x) => x.error && /limit/i.test(x.error.message))) throw new Error('rate limited');
        const byId = new Map(j.map((x) => [x.id, x]));
        return calls.map((c) => byId.get(c.id));
      } catch (e) { lastErr = e; }
    }
    await sleep(800 * (attempt + 1));
  }
  throw lastErr;
}

// Many read-only calls folded into Multicall3 aggregate3 eth_calls (allowFailure = true).
export async function ethCalls(pairs, fetchImpl = fetch, chunk = 400) {
  const res = [];
  const batch = [];
  for (let i = 0; i < pairs.length; i += chunk) batch.push({ jsonrpc: '2.0', id: batch.length, method: 'eth_call', params: [{ to: MULTICALL3, data: encodeAggregate3(pairs.slice(i, i + chunk)) }, 'latest'] });
  const r = await rpcBatch(batch, fetchImpl);
  for (const x of r) {
    if (!x || x.error) throw new Error('multicall failed: ' + (x?.error?.message || 'no result'));
    res.push(...decodeAggregate3(x.result));
  }
  return res;
}

// Read-only onchain state for feeds and tokens. No signing, no transactions.
export async function readChain({ feeds, tokens }, fetchImpl = fetch) {
  const pairs = [];
  for (const f of feeds) pairs.push([f.nav_feed_address, SEL.latestRoundData], [f.nav_feed_address, SEL.decimals]);
  for (const t of tokens) {
    const a = t.contract_address;
    pairs.push([a, SEL.totalSupply], [a, SEL.uiMultiplier], [a, SEL.newUIMultiplier], [a, SEL.effectiveAt], [a, SEL.pausedFeatures]);
  }
  const r = await ethCalls(pairs, fetchImpl);
  let i = 0;
  const feedState = {};
  for (const f of feeds) {
    const rd = decodeRoundData(r[i++]);
    const dec = decodeUint(r[i++]);
    feedState[f.contract_address.toLowerCase()] = rd && dec != null ? {
      feed: f.nav_feed_address,
      answer: Number(rd.answer) / 10 ** Number(dec),
      updatedAt: rd.updatedAt,
      roundId: rd.roundId,
    } : { feed: f.nav_feed_address, error: 'read failed' };
  }
  const tokenState = {};
  for (const t of tokens) {
    const ts = decodeUint(r[i++]);
    const um = decodeUint(r[i++]);
    const nm = decodeUint(r[i++]);
    const ea = decodeUint(r[i++]);
    const pf = r[i++];
    tokenState[t.contract_address.toLowerCase()] = {
      totalSupply: ts == null ? null : unitsToNumber(ts, t.decimals ?? 8),
      uiMultiplier: wadToNumber(um),
      newUIMultiplier: wadToNumber(nm),
      effectiveAt: ea == null ? null : Number(ea),
      pausedFeatures: pf ? decodeUintArray(pf).map((n) => PAUSABLE[n] || String(n)) : null,
    };
  }
  return { feedState, tokenState };
}

export async function blockNumber(fetchImpl = fetch) {
  const [r] = await rpcBatch([{ jsonrpc: '2.0', id: 1, method: 'eth_blockNumber', params: [] }], fetchImpl);
  return parseInt(r.result, 16);
}

// Announcement + UIMultiplierUpdated logs for the tracked tokens in a block range.
export async function scanCorporateLogs(addresses, fromBlock, toBlock, fetchImpl = fetch) {
  const logs = await getLogsRange({ addresses, topics: [[TOPIC.Announcement, TOPIC.UIMultiplierUpdated]], fromBlock, toBlock, fetchImpl });
  return logs.map((l) => {
    const base = { address: l.address.toLowerCase(), block: parseInt(l.blockNumber, 16), tx: l.transactionHash };
    if (l.topics[0] === TOPIC.Announcement) {
      const a = decodeAnnouncement(l);
      return { kind: 'Announcement', ...base, ...a, corporateActionId: corporateActionIdFromUri(a.uri) };
    }
    return { kind: 'UIMultiplierUpdated', ...base, ...decodeMultiplierUpdated(l) };
  });
}

// Feeds whose token is not (yet) in the API: read the B20 contract's identity onchain.
export async function readUnlisted(feeds, feedState, fetchImpl = fetch) {
  if (!feeds.length) return [];
  const pairs = feeds.flatMap((f) => [[f.contract_address, SEL.symbol], [f.contract_address, SEL.name], [f.contract_address, SEL.totalSupply]]);
  const r = await ethCalls(pairs, fetchImpl);
  return feeds.map((f, i) => {
    const s = feedState[f.contract_address.toLowerCase()] || {};
    const safe = (h) => { try { return h ? decodeString(h) : null; } catch { return null; } };
    const ts = decodeUint(r[i * 3 + 2]);
    return { address: f.contract_address, feed: f.nav_feed_address, symbol: safe(r[i * 3]), name: safe(r[i * 3 + 1]), rawSupply: ts == null ? null : ts.toString(), feedAnswer: s.answer ?? null, feedUpdatedAt: s.updatedAt ? new Date(s.updatedAt * 1000).toISOString().replace('.000', '') : null };
  });
}
