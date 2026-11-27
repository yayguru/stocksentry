// Natural-language front door. Deterministic intent routing over the agent's own tools, so every
// answer is traceable to data. (An LLM is not needed to pick between five tools.)
export function findToken(q, tokens) {
  const words = (q.match(/[A-Za-z][A-Za-z0-9.]{0,9}/g) || []);
  const bySym = new Map();
  for (const t of tokens) {
    bySym.set(t.symbol.toLowerCase(), t);
    const base = t.symbol.replace(/c$/, '').toLowerCase();
    if (!bySym.has(base)) bySym.set(base, t);
  }
  const stop = new Set(['is', 'it', 'a', 'an', 'the', 'to', 'of', 'on', 'in', 'for', 'and', 'or', 'can', 'i', 'me', 'my', 'now', 'safe', 'price', 'what', 'how', 'are', 'any', 'today', 'base', 'show', 'us', 'ok', 'do', 'not', 'up', 'new', 'all', 'by']);
  // Prefer exact tokenized symbols (e.g. "NVDAc"), then uppercase tickers, then any word.
  for (const w of words) if (/c$/.test(w) && /[A-Z]/.test(w) && bySym.has(w.toLowerCase())) return bySym.get(w.toLowerCase());
  for (const w of words) if (w === w.toUpperCase() && w.length >= 2 && bySym.has(w.toLowerCase())) return bySym.get(w.toLowerCase());
  for (const w of words) { const k = w.toLowerCase(); if (!stop.has(k) && k.length >= 3 && bySym.has(k)) return bySym.get(k); }
  const ql = q.toLowerCase();
  return tokens.find((t) => t.name && ql.includes(t.name.toLowerCase().split(/[ ,.]/)[0]) && t.name.split(/[ ,.]/)[0].length >= 4) || null;
}

export function intent(q) {
  const s = q.toLowerCase();
  if (/(brief|summary|what happened|overview|digest)/.test(s)) return 'brief';
  if (/(flow|creat|redeem|redemption|mint|burn|inflow|outflow|demand)/.test(s)) return 'flows';
  if (/(new listing|newly|listed|launch|first mint|new token|new stock)/.test(s)) return 'listings';
  if (/(no feed|without (a )?feed|no oracle|unpriced|no price)/.test(s)) return 'nofeed';
  if (/(dividend|split|corporate|multiplier|announcement)/.test(s)) return 'corporate';
  return 'safety';
}

export function answer(q, ctx) {
  const it = intent(q);
  const tok = findToken(q, ctx.tokens);
  if (it === 'safety') {
    if (!tok) return { intent: it, text: 'Name a ticker, e.g. "Is NVDAc safe to price right now?"' };
    const v = ctx.verdicts.find((x) => x.address.toLowerCase() === tok.contract_address.toLowerCase());
    if (!v) return { intent: it, token: tok.symbol, text: `${tok.symbol} has no supply on Base yet, so there is nothing to price.` };
    const bad = v.checks.filter((c) => c.status === 'warn' || c.status === 'fail');
    return { intent: it, token: tok.symbol, verdict: v, text: `${v.symbol}: ${v.level}${v.price != null ? ` at ${v.price} (feed updated ${v.priceUpdatedAt})` : ''}. ${bad.length ? bad.map((c) => c.detail).join(' ') : 'All checks passed: heartbeat, API vs chain NAV, multiplier, pauses, supply.'}` };
  }
  if (it === 'flows') {
    const f = tok ? ctx.flows.filter((x) => x.symbol === tok.symbol) : ctx.flows.slice(0, 5);
    if (!f.length) return { intent: it, text: tok ? `No mints or burns of ${tok.symbol} recorded in the last 24h.` : 'No flows recorded yet in the last 24h.' };
    return { intent: it, flows: f, text: f.map((x) => `${x.symbol}: net ${x.net > 0 ? "+" : ""}${+x.net.toFixed(4)} tokens${x.netUsd != null ? ` (${x.netUsd < 0 ? '-' : ''}$${Math.abs(Math.round(x.netUsd)).toLocaleString('en-US')})` : ''} from ${x.mints} mints and ${x.burns} burns in 24h`).join('; ') + '.' };
  }
  if (it === 'listings') {
    const l = ctx.brief?.facts?.newListings || [];
    const pre = (ctx.brief?.facts?.preListing || []).map((x) => ` Pre-listing radar: ${x.symbol} (${x.name}) has a live Chainlink feed but is not in the API yet.`).join('');
    return { intent: it, listings: l, text: (l.length ? `${l.length} tokens were first minted in the last 7 days. Newest: ${l.slice(0, 12).map((x) => `${x.symbol} (${x.firstMint.slice(0, 10)})`).join(', ')}${l.length > 12 ? ', …' : ''}.` : 'No first mints in the last 7 days.') + pre };
  }
  if (it === 'nofeed') {
    const n = ctx.verdicts.filter((v) => v.level === 'NO_FEED');
    return { intent: it, count: n.length, text: `${n.length} minted tokens have no Chainlink NAV feed listed, e.g. ${n.slice(0, 10).map((v) => v.symbol).join(', ')}. Apps should not price or lend against them from an oracle.` };
  }
  if (it === 'corporate') {
    const pend = ctx.verdicts.filter((v) => v.checks.some((c) => c.id === 'pending_multiplier' && c.status !== 'ok'));
    const ev = ctx.events.filter((e) => ['ANNOUNCEMENT', 'MULTIPLIER_SCHEDULED', 'MULTIPLIER_APPLIED', 'MULTIPLIER_UPDATE_LOGGED'].includes(e.type));
    const lifted = ctx.tokens.filter((t) => (t.multiplier ?? 1) !== 1 && (!tok || t.symbol === tok.symbol));
    return { intent: it, text: `${pend.length ? `Scheduled multiplier changes: ${pend.map((v) => v.symbol).join(', ')}. ` : 'No scheduled multiplier changes right now. '}${ev.length ? `${ev.length} corporate-action events seen recently. ` : ''}Tokens whose multiplier is no longer 1 (dividends reinvested or splits): ${lifted.slice(0, 12).map((t) => `${t.symbol} ${+t.multiplier.toFixed(6)}`).join(', ')}.` };
  }
  return { intent: 'brief', text: ctx.brief?.text || 'No brief yet.' };
}
