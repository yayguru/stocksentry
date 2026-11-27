import { fetchAllTokens, fetchNavFeeds, readChain, readUnlisted, scanCorporateLogs, RPCS, fetchCorporateAction } from './sources.js';
import { priceSafety } from './verdict.js';
import { compact, diffSnapshots, severity } from './detect.js';
import { scanMintBurn, blockTime, aggregateFlows } from './flows.js';
import { buildFacts, renderBrief, proseBrief } from './brief.js';
import { marketState } from './market.js';

// Per-cycle block budget per log job (1000-block windows): keeps each run under Worker subrequest limits
// while the first 24h of mint/burn history backfills over the first few cycles.
const BUDGET = { mint: 6000, burn: 6000, corporate: 2000 };
const START_BACK = { mint: 43_200, burn: 43_200, corporate: 1000 }; // 43,200 blocks = 24h at 2s

async function head(fetchImpl) {
  for (const url of RPCS) {
    try {
      const r = await fetchImpl(url, { method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify([{ jsonrpc: '2.0', id: 1, method: 'eth_getBlockByNumber', params: ['latest', false] }]) });
      const [j] = await r.json();
      return { block: parseInt(j.result.number, 16), ts: parseInt(j.result.timestamp, 16) };
    } catch (e) { /* try next */ }
  }
  throw new Error('no RPC head');
}

// One autonomous cycle: observe -> verify -> diff -> log scan -> brief -> alert.
export async function runCycle({ store, ai = null, fetchImpl = fetch, nowS = Math.floor(Date.now() / 1000), notify = null, forceProse = false }) {
  const t0 = Date.now();
  const [tokens, feeds, h] = await Promise.all([fetchAllTokens(fetchImpl), fetchNavFeeds(fetchImpl), head(fetchImpl)]);
  const feedTokens = new Set(feeds.map((f) => f.contract_address.toLowerCase()));
  const tracked = tokens.filter((t) => (t.total_supply || 0) > 0 || feedTokens.has(t.contract_address.toLowerCase()));
  const { feedState, tokenState } = await readChain({ feeds, tokens: tracked }, fetchImpl);

  const listed = new Set(tokens.map((t) => t.contract_address.toLowerCase()));
  let preListing = [];
  try { preListing = await readUnlisted(feeds.filter((f) => !listed.has(f.contract_address.toLowerCase())), feedState, fetchImpl); } catch { /* optional */ }

  const verdicts = tracked.map((t) => {
    const a = t.contract_address.toLowerCase();
    return priceSafety({ token: t, feed: feedState[a], chain: tokenState[a], nowS });
  });
  const vBy = Object.fromEntries(verdicts.map((v) => [v.address.toLowerCase(), v]));
  const snapshot = {};
  for (const t of tracked) { const a = t.contract_address.toLowerCase(); snapshot[a] = compact(t, tokenState[a], vBy[a]); }

  const prev = await store.get('snapshot', {});
  const events = diffSnapshots(prev, snapshot, nowS);
  const prevPre = new Set((await store.get('preListing', [])).map((x) => x.address.toLowerCase()));
  if (Object.keys(prev).length) for (const x of preListing) if (!prevPre.has(x.address.toLowerCase())) events.push({ type: 'FEED_BEFORE_LISTING', address: x.address, symbol: x.symbol, at: new Date(nowS * 1000).toISOString().replace('.000', ''), ...x });
  await store.put('preListing', preListing);

  // Scan mint, burn and corporate-action logs since each job's cursor (bounded per cycle).
  const cursor = await store.get('cursors', {});
  const live = tracked.filter((t) => (t.total_supply || 0) > 0);
  const addrs = live.map((t) => t.contract_address);
  const symBy = Object.fromEntries(tracked.map((t) => [t.contract_address.toLowerCase(), t]));
  const scanned = {};
  const errors = [];
  for (const job of ['mint', 'burn', 'corporate']) {
    const from = (cursor[job] ?? h.block - START_BACK[job]) + 1;
    const to = Math.min(h.block, from + BUDGET[job] - 1);
    if (to < from) { scanned[job] = 0; continue; }
    try {
      if (job === 'corporate') {
        const logs = await scanCorporateLogs(addrs, from, to, fetchImpl);
        for (const l of logs) {
          const t = symBy[l.address];
          const e = { type: l.kind === 'Announcement' ? 'ANNOUNCEMENT' : 'MULTIPLIER_UPDATE_LOGGED', symbol: t?.symbol, at: new Date(blockTime(l.block, h.block, h.ts) * 1000).toISOString().replace('.000', ''), ...l };
          if (l.corporateActionId) { try { e.corporateAction = await fetchCorporateAction(l.corporateActionId, fetchImpl); } catch { /* optional */ } }
          events.push(e);
        }
        scanned[job] = logs.length;
      } else {
        const logs = await scanMintBurn({ addresses: addrs, fromBlock: from, toBlock: to, kind: job, fetchImpl });
        const rows = logs.filter((l) => symBy[l.address]).map((l) => {
          const t = symBy[l.address];
          const d = 10n ** BigInt(t.decimals ?? 8);
          return { ...l, symbol: t.symbol, amount: Number(l.raw / d) + Number(l.raw % d) / Number(d), ts: blockTime(l.block, h.block, h.ts) };
        });
        await store.addFlows(rows);
        scanned[job] = rows.length;
      }
      cursor[job] = to;
    } catch (e) {
      errors.push(`${job}: ${e.message}`);
    }
  }
  cursor.lastError = errors.length ? errors.join('; ') : null;
  cursor.behind = { mint: h.block - (cursor.mint ?? 0), burn: h.block - (cursor.burn ?? 0) };

  for (const e of events) e.severity = severity(e);
  await store.addEvents(events);
  await store.put('snapshot', snapshot);
  await store.put('cursors', cursor);
  await store.put('tokens', tokens.map(({ description, ...rest }) => rest));
  await store.put('verdicts', verdicts);

  const flowRows = await store.flowsSince(nowS - 86400);
  const navBy = Object.fromEntries(verdicts.filter((v) => v.price != null).map((v) => [v.symbol, v.price]));
  const flows = aggregateFlows(flowRows, navBy);
  const recent = await store.events({ since: new Date((nowS - 86400) * 1000).toISOString(), limit: 50 });
  const facts = buildFacts({ tokens, verdicts, flows, events: recent, nowS, preListing });
  const det = renderBrief(facts);
  const lastBrief = await store.get('brief', null);
  // Deterministic text is rebuilt every cycle. LLM prose is refreshed at most hourly and kept with its own timestamp.
  let prose = lastBrief?.prose || null;
  if (ai && (forceProse || !prose || nowS - (prose.ts || 0) > 3600)) prose = { ts: nowS, at: new Date(nowS * 1000).toISOString().replace('.000', ''), ...(await proseBrief(ai, det)), source: det };
  const brief = { ts: nowS, text: det, mode: 'deterministic', facts, prose };
  await store.put('brief', brief);
  await store.put('flows24h', flows);
  if (nowS % 86400 < 600) await store.prune(nowS);

  const meta = { at: new Date(nowS * 1000).toISOString(), ms: Date.now() - t0, tokens: tokens.length, tracked: tracked.length, feeds: feeds.length, events: events.length, scanned, backfillBlocksLeft: cursor.behind, head: h.block, market: marketState(nowS), lastError: cursor.lastError || null };
  await store.put('lastRun', meta);
  if (notify && events.length) await notify(events);
  return { meta, events };
}
