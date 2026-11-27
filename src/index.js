import { Store } from './store.js';
import { runCycle } from './agent.js';
import { readChain, fetchNavFeeds } from './sources.js';
import { priceSafety } from './verdict.js';
import { answer, findToken } from './ask.js';
import { handleMcp } from './mcp.js';
import { marketState } from './market.js';
import { renderPage } from './ui.js';

const SEV = { low: 0, medium: 1, high: 2 };
const json = (o, status = 200) => new Response(JSON.stringify(o, null, 2), { status, headers: { 'content-type': 'application/json; charset=utf-8', 'access-control-allow-origin': '*', 'cache-control': 'no-store' } });

async function context(store) {
  const [tokens, verdicts, brief, flows, events, lastRun] = await Promise.all([
    store.get('tokens', []), store.get('verdicts', []), store.get('brief', null), store.get('flows24h', []),
    store.events({ limit: 100 }), store.get('lastRun', null),
  ]);
  return { tokens, verdicts, brief, flows, events, lastRun };
}

async function liveSafety(store, sym, atIso) {
  const tokens = await store.get('tokens', []);
  const tok = /^0x[0-9a-f]{40}$/i.test(sym) ? tokens.find((t) => t.contract_address.toLowerCase() === sym.toLowerCase()) : findToken(sym, tokens);
  if (!tok) throw new Error(`Unknown token: ${sym}`);
  const feeds = (await fetchNavFeeds()).filter((f) => f.contract_address.toLowerCase() === tok.contract_address.toLowerCase());
  const { feedState, tokenState } = await readChain({ feeds, tokens: [tok] });
  const a = tok.contract_address.toLowerCase();
  const real = Math.floor(Date.now() / 1000);
  const nowS = atIso ? Math.floor(Date.parse(atIso) / 1000) : real;
  if (!Number.isFinite(nowS)) throw new Error('Bad ?at timestamp');
  const v = priceSafety({ token: tok, feed: feedState[a], chain: tokenState[a], nowS });
  if (atIso) { v.simulatedClock = true; v.note = `Live onchain data read at ${new Date(real * 1000).toISOString()}, judged as if the time were ${new Date(nowS * 1000).toISOString()}.`; }
  v.market = marketState(nowS);
  v.feed = feedState[a]?.feed || null;
  return v;
}

function safeWebhookUrl(u) {
  try {
    const x = new URL(u);
    if (x.protocol !== 'https:') return false;
    if (/^(localhost|127\.|10\.|192\.168\.|169\.254\.|0\.|\[)/.test(x.hostname) || x.hostname.endsWith('.internal')) return false;
    return true;
  } catch { return false; }
}

async function notifySubscribers(store, events) {
  const subs = await store.subscribers();
  await Promise.all(subs.map(async (s) => {
    const mine = events.filter((e) => SEV[e.severity] >= SEV[s.min_severity] && (!s.symbols.length || s.symbols.includes(e.symbol)));
    if (!mine.length) return;
    try { await fetch(s.url, { method: 'POST', headers: { 'content-type': 'application/json', 'user-agent': 'stocksentry/0.1' }, body: JSON.stringify({ source: 'stocksentry', events: mine }) }); } catch { /* best effort */ }
  }));
}

function atom(events, origin) {
  const esc = (s) => String(s).replace(/[<&>"]/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;' }[c]));
  const items = events.slice(0, 50).map((e, i) => `<entry><id>${origin}/events/${esc(e.at)}-${i}</id><title>${esc(`${e.type} ${e.symbol || ''}`)}</title><updated>${esc(e.at)}</updated><content type="text">${esc(JSON.stringify(e))}</content></entry>`).join('');
  return `<?xml version="1.0" encoding="utf-8"?><feed xmlns="http://www.w3.org/2005/Atom"><title>StockSentry alerts</title><id>${origin}/feed.xml</id><updated>${new Date().toISOString()}</updated>${items}</feed>`;
}

export default {
  async fetch(request, env, ctx) {
    const store = new Store(env.DB);
    const url = new URL(request.url);
    const p = url.pathname;
    try {
      if (request.method === 'OPTIONS') return new Response(null, { headers: { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'content-type, mcp-session-id, mcp-protocol-version', 'access-control-allow-methods': 'GET, POST, OPTIONS' } });
      if (p === '/' && request.method === 'GET') return new Response(renderPage(await context(store), url.origin), { headers: { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' } });
      if (p === '/api/health') { const r = await store.get('lastRun'); return json({ ok: true, lastRun: r, lastCron: await store.get('lastCron'), market: marketState(Math.floor(Date.now() / 1000)) }); }
      if (p === '/api/tokens') {
        const { tokens, verdicts } = await context(store);
        const q = (url.searchParams.get('q') || '').toLowerCase();
        const vb = Object.fromEntries(verdicts.map((v) => [v.address.toLowerCase(), v.level]));
        return json(tokens.filter((t) => !q || t.symbol.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)).map((t) => ({ ...t, verdict: vb[t.contract_address.toLowerCase()] || null })));
      }
      if (p === '/api/safety') return json(await store.get('verdicts', []));
      if (p.startsWith('/api/safety/')) return json(await liveSafety(store, decodeURIComponent(p.slice(12)), url.searchParams.get('at')));
      if (p === '/api/events') return json(await store.events({ since: url.searchParams.get('since'), type: url.searchParams.get('type'), limit: Math.min(+url.searchParams.get('limit') || 100, 500) }));
      if (p === '/api/flows') return json(await store.get('flows24h', []));
      if (p === '/api/brief') return json(await store.get('brief', null));
      if (p === '/api/ask' && request.method === 'POST') { const { q } = await request.json(); return json(answer(String(q || '').slice(0, 300), await context(store))); }
      if (p === '/api/subscribe' && request.method === 'POST') {
        const b = await request.json();
        if (!safeWebhookUrl(b.url)) return json({ error: 'url must be a public https URL' }, 400);
        const id = crypto.randomUUID();
        await store.addSubscriber({ id, url: b.url, symbols: Array.isArray(b.symbols) ? b.symbols.slice(0, 50).map(String) : [], minSeverity: SEV[b.minSeverity] != null ? b.minSeverity : 'high' });
        return json({ id, unsubscribe: `${url.origin}/api/unsubscribe/${id}` });
      }
      if (p.startsWith('/api/unsubscribe/')) { await store.removeSubscriber(p.slice(17)); return json({ ok: true }); }
      if (p === '/feed.xml') return new Response(atom(await store.events({ limit: 50 }), url.origin), { headers: { 'content-type': 'application/atom+xml; charset=utf-8' } });
      if (p === '/api/run' && request.method === 'POST') {
        const last = await store.get('lastRun');
        if (last && Date.now() - Date.parse(last.at) < 60_000) return json({ skipped: 'ran less than 60s ago', lastRun: last });
        const r = await runCycle({ store, ai: env.AI, notify: (ev) => notifySubscribers(store, ev), forceProse: url.searchParams.get('prose') === '1' });
        return json(r);
      }
      if (p === '/mcp') {
        if (request.method === 'GET') return json({ name: 'stocksentry', transport: 'streamable-http (POST JSON-RPC)', tools: (await import('./mcp.js')).TOOLS.map((t) => t.name) });
        const body = await request.json();
        const c = await context(store);
        const tools = {
          price_safety: ({ symbol }) => liveSafety(store, String(symbol)),
          list_tokens: ({ query = '', onlyWithFeed = false, limit = 25 }) => {
            const vb = Object.fromEntries(c.verdicts.map((v) => [v.address.toLowerCase(), v]));
            const q = String(query).toLowerCase();
            return { tokens: c.tokens.filter((t) => (!q || t.symbol.toLowerCase().includes(q) || t.name.toLowerCase().includes(q)) && (!onlyWithFeed || vb[t.contract_address.toLowerCase()]?.price != null)).slice(0, Math.min(limit, 100)).map((t) => ({ symbol: t.symbol, name: t.name, address: t.contract_address, supply: t.total_supply ?? 0, multiplier: t.multiplier, verdict: vb[t.contract_address.toLowerCase()]?.level ?? null, price: vb[t.contract_address.toLowerCase()]?.price ?? null })) };
          },
          ap_flows: ({ symbol }) => ({ windowHours: 24, flows: symbol ? c.flows.filter((f) => f.symbol.toLowerCase() === String(symbol).toLowerCase() || f.symbol.toLowerCase() === String(symbol).toLowerCase() + 'c') : c.flows }),
          recent_events: ({ hours = 24, type }) => store.events({ since: new Date(Date.now() - hours * 3600e3).toISOString(), type }).then((events) => ({ events })),
          daily_brief: () => ({ text: c.brief?.text, facts: c.brief?.facts, llmProse: c.brief?.prose ? { mode: c.brief.prose.mode, at: c.brief.prose.at, text: c.brief.prose.mode === 'llm-grounded' ? c.brief.prose.text : null } : null }),
          ask: ({ question }) => answer(String(question), c),
        };
        const out = Array.isArray(body) ? (await Promise.all(body.map((m) => handleMcp(m, tools)))).filter(Boolean) : await handleMcp(body, tools);
        if (out === null || (Array.isArray(out) && !out.length)) return new Response(null, { status: 202 });
        return json(out);
      }
      if (p === '/llms.txt') return new Response(`# StockSentry\n> Price-safety and research agent for Coinbase tokenized stocks on Base. Read-only. Never trades.\n\n- MCP: ${url.origin}/mcp (POST JSON-RPC, tools: price_safety, list_tokens, ap_flows, recent_events, daily_brief, ask)\n- GET ${url.origin}/api/safety/{symbol}\n- GET ${url.origin}/api/flows\n- GET ${url.origin}/api/brief\n- GET ${url.origin}/feed.xml\n- Source: https://github.com/yayguru/stocksentry\n`, { headers: { 'content-type': 'text/plain; charset=utf-8' } });
      return json({ error: 'not found' }, 404);
    } catch (e) {
      return json({ error: e.message }, 500);
    }
  },
  async scheduled(event, env, ctx) {
    const store = new Store(env.DB);
    ctx.waitUntil(runCycle({ store, ai: env.AI, notify: (ev) => notifySubscribers(store, ev) })
      .then(() => store.put('lastCron', { at: new Date().toISOString(), ok: true }))
      .catch((e) => store.put('lastCron', { at: new Date().toISOString(), ok: false, error: String(e && e.stack || e).slice(0, 500) })));
  },
};
