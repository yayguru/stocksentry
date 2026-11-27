// Deterministic daily brief built only from computed facts, plus an optional LLM rewrite that is
// rejected if it introduces any number that is not in the facts ("no invented numbers" guard).
export function buildFacts({ tokens, verdicts, flows, events, nowS, preListing = [] }) {
  const live = tokens.filter((t) => (t.total_supply || 0) > 0);
  const weekAgo = nowS - 7 * 86400;
  const newListings = live.filter((t) => t.first_mint_date && Date.parse(t.first_mint_date) / 1000 >= weekAgo)
    .sort((a, b) => Date.parse(b.first_mint_date) - Date.parse(a.first_mint_date))
    .map((t) => ({ symbol: t.symbol, name: t.name, firstMint: t.first_mint_date }));
  const levels = {};
  for (const v of verdicts) levels[v.level] = (levels[v.level] || 0) + 1;
  const withNav = verdicts.filter((v) => v.price != null);
  const capUsd = withNav.reduce((s, v) => {
    const t = tokens.find((x) => x.contract_address.toLowerCase() === v.address.toLowerCase());
    return s + (t?.total_supply || 0) * v.price;
  }, 0);
  const creators = flows.filter((f) => f.net > 0).slice(0, 3);
  const redeemers = flows.filter((f) => f.net < 0).slice(0, 3);
  return {
    generatedAt: new Date(nowS * 1000).toISOString().replace('.000', ''),
    listed: tokens.length,
    minted: live.length,
    withFeed: withNav.length,
    noFeed: live.length - withNav.length,
    navCoveredUsd: Math.round(capUsd),
    levels,
    newListings,
    flowWindowH: 24,
    mintTx: flows.reduce((s, f) => s + f.mints, 0),
    burnTx: flows.reduce((s, f) => s + f.burns, 0),
    topCreations: creators,
    topRedemptions: redeemers,
    preListing: preListing.map((x) => ({ symbol: x.symbol, name: x.name, address: x.address, feedAnswer: x.feedAnswer, feedUpdatedAt: x.feedUpdatedAt, rawSupply: x.rawSupply })),
    alerts: events.filter((e) => e.severity === 'high').slice(0, 5),
  };
}

const usd = (n) => (n == null ? 'n/a' : (n < 0 ? '-$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'));
const flowLine = (f) => `${f.symbol} net ${f.net > 0 ? "+" : ""}${+f.net.toFixed(4)} tokens${f.netUsd != null ? ` (${usd(f.netUsd)})` : ''}, ${f.mints} mints / ${f.burns} burns`;

export function renderBrief(f) {
  const lines = [];
  lines.push(`StockSentry brief, ${f.generatedAt} UTC`);
  lines.push(`Universe: ${f.listed} Coinbase tokenized stocks listed by the API, ${f.minted} with supply on Base. ${f.withFeed} have a readable Chainlink NAV feed; ${f.noFeed} minted tokens have no onchain reference price.`);
  lines.push(`Supply covered by NAV feeds: ${usd(f.navCoveredUsd)}.`);
  lines.push(`Price safety now: ${Object.entries(f.levels).map(([k, v]) => `${v} ${k}`).join(', ') || 'no verdicts yet'}.`);
  if (f.newListings.length) lines.push(`First minted in the last 7 days: ${f.newListings.slice(0, 8).map((n) => n.symbol).join(', ')}${f.newListings.length > 8 ? ` and ${f.newListings.length - 8} more` : ''}.`);
  for (const x of f.preListing || []) lines.push(`Pre-listing radar: ${x.symbol || x.address} (${x.name || 'unnamed'}) already has a B20 contract and a live Chainlink feed reading ${x.feedAnswer == null ? 'n/a' : Math.round(x.feedAnswer * 100) / 100}, with ${x.rawSupply === '0' ? 'zero supply' : `raw supply ${x.rawSupply}`} and no entry in the public API yet.`);
  lines.push(`AP flows, last ${f.flowWindowH}h (tracked tokens): ${f.mintTx} mint and ${f.burnTx} burn transfers.`);
  if (f.topCreations.length) lines.push(`Largest net creations: ${f.topCreations.map(flowLine).join('; ')}.`);
  if (f.topRedemptions.length) lines.push(`Largest net redemptions: ${f.topRedemptions.map(flowLine).join('; ')}.`);
  if (f.alerts.length) lines.push(`High-severity alerts: ${f.alerts.map((a) => `${a.type} ${a.symbol}`).join(', ')}.`);
  lines.push('Research only. Not investment advice. StockSentry never trades or moves funds.');
  return lines.join('\n');
}

export function numbersIn(text) {
  return (text.match(/\d[\d,]*(?:\.\d+)?/g) || []).map((s) => s.replace(/,/g, '')).map((s) => s.replace(/\.0+$/, ''));
}

// True if every number in `candidate` appears in `source`.
export function grounded(candidate, source) {
  const allowed = new Set(numbersIn(source));
  return numbersIn(candidate).every((n) => allowed.has(n));
}

export async function proseBrief(ai, deterministic) {
  if (!ai) return { text: deterministic, mode: 'deterministic' };
  try {
    const r = await ai.run('@cf/meta/llama-3.3-70b-instruct-fp8-fast', {
      messages: [
        { role: 'system', content: 'You rewrite market-data notes into a crisp 4-6 sentence research brief for crypto-native readers. Use ONLY facts present in the notes. Copy every number character-for-character exactly as written in the notes: never round, abbreviate (no k or million suffixes), convert, sum, or compute percentages. Do not add dates, prices, predictions or advice. Keep tickers exactly as written. End with: Research only, not investment advice.' },
        { role: 'user', content: deterministic },
      ],
      max_tokens: 400,
    });
    const text = (r?.response || '').trim();
    if (text && grounded(text, deterministic)) return { text, mode: 'llm-grounded' };
    const allowed = new Set(numbersIn(deterministic));
    const bad = [...new Set(numbersIn(text).filter((n) => !allowed.has(n)))].slice(0, 8);
    return { text: deterministic, mode: 'llm-rejected', rejectedNumbers: bad, rejectedText: text.slice(0, 1500) };
  } catch (e) {
    return { text: deterministic, mode: 'deterministic (llm unavailable)' };
  }
}
