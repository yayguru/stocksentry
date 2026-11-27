// Live, read-only run against the real Coinbase API and Base mainnet. Prints verdicts.
import { fetchAllTokens, fetchNavFeeds, readChain } from '../src/sources.js';
import { priceSafety } from '../src/verdict.js';
const t0 = Date.now();
const [tokens, feeds] = await Promise.all([fetchAllTokens(), fetchNavFeeds()]);
const live = tokens.filter((t) => (t.total_supply || 0) > 0);
const { feedState, tokenState } = await readChain({ feeds, tokens: live });
const nowS = Math.floor(Date.now() / 1000);
const feedBy = Object.fromEntries(feeds.map((f) => [f.contract_address.toLowerCase(), f]));
const out = live.map((t) => priceSafety({ token: t, feed: feedState[t.contract_address.toLowerCase()], chain: tokenState[t.contract_address.toLowerCase()], nowS }));
const counts = out.reduce((m, v) => ((m[v.level] = (m[v.level] || 0) + 1), m), {});
console.log({ tokens: tokens.length, live: live.length, feeds: feeds.length, ms: Date.now() - t0, counts });
for (const v of out.filter((v) => v.level !== 'NO_FEED')) console.log(v.symbol, v.level, v.price, v.priceUpdatedAt, v.checks.filter((c) => c.status !== 'ok').map((c) => c.id + ':' + c.detail).join(' | '));
const warnSupply = out.filter((v) => v.checks.some((c) => c.id === 'supply' && c.status !== 'ok'));
console.log('supply mismatches', warnSupply.length, warnSupply.slice(0, 3).map((v) => v.checks.find((c) => c.id === 'supply').detail));
const nullReads = Object.values(tokenState).filter((s) => s.totalSupply == null).length;
console.log('null token reads', nullReads, 'pending', Object.entries(tokenState).filter(([, s]) => s.effectiveAt > nowS));
