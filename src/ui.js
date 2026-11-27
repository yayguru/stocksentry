const esc = (s) => String(s ?? '').replace(/[<&>"']/g, (c) => ({ '<': '&lt;', '&': '&amp;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const usd = (n) => (n == null ? '—' : (n < 0 ? '−$' : '$') + Math.abs(Math.round(n)).toLocaleString('en-US'));
const ago = (iso, now) => { if (!iso) return '—'; const s = Math.max(0, (now - Date.parse(iso)) / 1000); return s < 3600 ? `${Math.round(s / 60)}m ago` : s < 172800 ? `${(s / 3600).toFixed(1)}h ago` : `${Math.round(s / 86400)}d ago`; };
const LV = { OK_TO_PRICE: ['ok', 'OK to price'], CAUTION: ['warn', 'Caution'], DISPLAY_ONLY: ['hold', 'Display only'], DO_NOT_SETTLE: ['bad', 'Do not settle'], NO_FEED: ['none', 'No feed'] };

export function renderPage(c, origin) {
  const now = Date.now();
  const f = c.brief?.facts || {};
  const priced = c.verdicts.filter((v) => v.level !== 'NO_FEED').sort((a, b) => a.symbol.localeCompare(b.symbol));
  const icon = Object.fromEntries(c.tokens.map((t) => [t.symbol, t.icon_url]));
  const maxAbs = Math.max(1, ...c.flows.filter((x) => x.netUsd != null).map((x) => Math.abs(x.netUsd)));
  const m = c.lastRun?.market || {};
  const rows = priced.map((v) => {
    const [cls, label] = LV[v.level] || ['none', v.level];
    const issues = v.checks.filter((k) => k.status !== 'ok' && k.status !== 'note');
    return `<tr data-sym="${esc(v.symbol)}"><td class="sym">${icon[v.symbol] ? `<img src="${esc(icon[v.symbol])}" alt="">` : ''}<b>${esc(v.symbol)}</b></td><td class="num">${v.price != null ? '$' + v.price.toLocaleString('en-US', { maximumFractionDigits: 2 }) : '—'}</td><td class="dim">${ago(v.priceUpdatedAt, now)}</td><td><span class="badge ${cls}">${label}</span></td><td class="dim small">${issues.length ? esc(issues.map((k) => k.detail).join(' ')) : `${v.checks.length} checks passed`}</td><td><button class="mini" onclick="check('${esc(v.symbol)}')">Re-check live</button></td></tr>`;
  }).join('');
  const flowRows = c.flows.slice(0, 10).map((x) => {
    const w = x.netUsd != null ? Math.round((Math.abs(x.netUsd) / maxAbs) * 100) : 0;
    return `<div class="flow"><span class="fs">${esc(x.symbol)}</span><span class="bar"><i class="${x.net >= 0 ? 'in' : 'out'}" style="width:${w}%"></i></span><span class="num">${x.netUsd != null ? usd(x.netUsd) : `${x.net > 0 ? '+' : ''}${x.net} tok`}</span><span class="dim small">${x.mints}▲ ${x.burns}▼</span></div>`;
  }).join('') || '<p class="dim">Collecting mint/burn logs… first full 24h window fills after two cycles.</p>';
  const evs = c.events.slice(0, 12).map((e) => `<li><span class="sev ${esc(e.severity)}"></span><b>${esc(e.type)}</b> ${esc(e.symbol || '')} <span class="dim small">${esc(e.at)}</span>${e.notionalUsd != null ? ` <span class="num">${usd(e.notionalUsd)}</span>` : ''}</li>`).join('') || '<li class="dim">No events yet. The first run is a silent baseline; changes after it become events.</li>';
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>StockSentry — price-safety agent for tokenized stocks on Base</title>
<meta name="description" content="Before your app or agent prices, lends against or settles a tokenized stock on Base, ask StockSentry if the oracle is live.">
<style>
:root{--bg:#07090f;--card:#0f1320;--line:#1c2235;--tx:#e8ecf6;--dim:#8a93ab;--blue:#0052ff;--ok:#22c55e;--warn:#f5b301;--bad:#ff4d4f;--hold:#7c8cff}
*{box-sizing:border-box}body{margin:0;background:radial-gradient(1200px 500px at 70% -10%,#0b2a7a55,transparent),var(--bg);color:var(--tx);font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,Segoe UI,sans-serif}
.wrap{max-width:1180px;margin:0 auto;padding:28px 20px 60px}header{display:flex;justify-content:space-between;align-items:center;gap:16px;flex-wrap:wrap}
.logo{display:flex;align-items:center;gap:10px;font-weight:700;font-size:20px}.logo i{width:28px;height:28px;border-radius:8px;background:var(--blue);display:inline-block;box-shadow:0 0 30px #0052ff88}
.pill{border:1px solid var(--line);border-radius:999px;padding:6px 12px;font-size:13px;color:var(--dim)}.pill b{color:var(--tx)}.dot{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:6px;background:${m.feedWindowOpen ? 'var(--ok)' : 'var(--hold)'}}
h1{font-size:40px;line-height:1.1;margin:34px 0 10px;letter-spacing:-.02em}h1 span{color:#6f9bff}.lead{color:var(--dim);max-width:760px;font-size:17px}
.ask{display:flex;gap:10px;margin:22px 0 8px}.ask input{flex:1;background:var(--card);border:1px solid var(--line);color:var(--tx);border-radius:12px;padding:15px 16px;font-size:16px}.ask button,.mini{background:var(--blue);color:#fff;border:0;border-radius:12px;padding:0 20px;font-weight:600;cursor:pointer}
.mini{border-radius:8px;padding:6px 10px;font-size:12px;background:#1a2a55}.chips{display:flex;gap:8px;flex-wrap:wrap}.chip{font-size:13px;border:1px solid var(--line);border-radius:999px;padding:5px 11px;color:var(--dim);cursor:pointer}
#answer{white-space:pre-wrap;background:var(--card);border:1px solid var(--line);border-radius:12px;padding:14px 16px;margin-top:12px;display:none}
.kpis{display:grid;grid-template-columns:repeat(5,1fr);gap:12px;margin:28px 0}.kpi{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:14px}.kpi b{font-size:26px;display:block}.kpi span{color:var(--dim);font-size:13px}
.grid{display:grid;grid-template-columns:1.6fr 1fr;gap:16px}.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:18px}.card h2{font-size:15px;margin:0 0 12px;color:var(--dim);font-weight:600;text-transform:uppercase;letter-spacing:.06em}
table{width:100%;border-collapse:collapse}td{padding:9px 6px;border-top:1px solid var(--line);vertical-align:middle}.sym{display:flex;align-items:center;gap:8px}.sym img{width:22px;height:22px;border-radius:50%}
.num{font-variant-numeric:tabular-nums;text-align:right;white-space:nowrap}.dim{color:var(--dim)}.small{font-size:12px}
.badge{font-size:12px;font-weight:700;border-radius:999px;padding:4px 10px;white-space:nowrap}.badge.ok{background:#22c55e22;color:var(--ok)}.badge.warn{background:#f5b30122;color:var(--warn)}.badge.bad{background:#ff4d4f22;color:var(--bad)}.badge.hold{background:#7c8cff22;color:var(--hold)}.badge.none{background:#ffffff11;color:var(--dim)}
.flow{display:grid;grid-template-columns:70px 1fr 90px 60px;gap:8px;align-items:center;margin:7px 0}.bar{height:10px;background:#ffffff0a;border-radius:6px;overflow:hidden}.bar i{display:block;height:100%}.bar .in{background:var(--ok)}.bar .out{background:var(--bad)}
ul{list-style:none;padding:0;margin:0}li{padding:7px 0;border-top:1px solid var(--line)}.sev{display:inline-block;width:8px;height:8px;border-radius:50%;margin-right:8px;background:var(--dim)}.sev.high{background:var(--bad)}.sev.medium{background:var(--warn)}
pre{background:#060810;border:1px solid var(--line);border-radius:10px;padding:12px;overflow:auto;font-size:12.5px;color:#b9c6ff}
.brief{white-space:pre-wrap}.tm{margin:-4px 0 8px}.tm select{background:#0a0e1a;color:var(--tx);border:1px solid var(--line);border-radius:8px;padding:4px 8px}.tag{font-size:11px;color:var(--dim);border:1px solid var(--line);border-radius:6px;padding:2px 6px;margin-left:6px}
footer{margin-top:30px;color:var(--dim);font-size:12.5px}a{color:#8fb0ff}
@media(max-width:900px){.kpis{grid-template-columns:repeat(2,1fr)}.grid{grid-template-columns:1fr}h1{font-size:30px}}
</style></head><body><div class="wrap">
<header><div class="logo"><i></i>StockSentry</div><div class="pill"><span class="dot"></span><b>${m.feedWindowOpen ? '24/5 feed window open' : 'Feed window closed — feeds hold last value'}</b> · US cash session ${m.regularSessionOpen ? 'open' : 'closed'}${m.earlyClose ? ' (early close 13:00 ET)' : ''} · last cycle ${esc(c.lastRun ? ago(c.lastRun.at, now) : 'never')}</div></header>
<h1>Is it safe to <span>price this stock</span> right now?</h1>
<p class="lead">An autonomous agent that watches every Coinbase tokenized stock on Base. It cross-checks the Coinbase API against Chainlink NAV feeds and the B20 contracts, knows the US market calendar, and tells apps and other agents when a price is live, frozen, or about to jump on a corporate action. Read-only. It never trades.</p>
<div class="ask"><input id="q" placeholder="Ask: Is NVDAc safe to price? Biggest redemptions today? Any new listings?" onkeydown="if(event.key==='Enter')ask()"><button onclick="ask()">Ask</button></div>
<div class="chips">${['Is TSLAc safe to price right now?', 'Biggest creations and redemptions today?', 'Which tokens have no price feed?', 'Any new listings this week?', 'Which stocks had dividends or splits?', 'Give me the brief'].map((x) => `<span class="chip" onclick="q.value=this.textContent;ask()">${x}</span>`).join('')}</div>
<div id="answer"></div>
<div class="kpis"><div class="kpi"><b>${f.listed ?? '—'}</b><span>tokenized stocks listed</span></div><div class="kpi"><b>${f.minted ?? '—'}</b><span>with supply on Base</span></div><div class="kpi"><b>${f.withFeed ?? '—'}</b><span>with a live NAV feed</span></div><div class="kpi"><b>${f.noFeed ?? '—'}</b><span>minted, no onchain price</span></div><div class="kpi"><b>${f.mintTx ?? 0} / ${f.burnTx ?? 0}</b><span>AP mints / burns, 24h</span></div></div>
<div class="grid"><div class="card"><h2>Price safety · tokens with a Chainlink NAV feed</h2><div class="tm small dim">Judge live data at <select id="at" onchange="window.__at=this.value"><option value="">now (real clock)</option><option value="sat">next Saturday 12:00 ET (simulated)</option><option value="tue">next Tuesday 12:00 ET, feed unchanged (simulated)</option></select></div><table>${rows || '<tr><td class="dim">Waiting for the first cycle…</td></tr>'}</table>
<p class="small dim">Checks: heartbeat measured in <i>open</i> 24/5 hours (NYSE holidays aware) · API nav_price vs onchain latestRoundData · API vs onchain multiplier · scheduled ERC-8056 multiplier flips · B20 paused features · API vs onchain totalSupply.</p></div>
<div><div class="card"><h2>AP flows · net, last 24h</h2>${flowRows}</div><div class="card" style="margin-top:16px"><h2>Events</h2><ul>${evs}</ul></div>${(f.preListing || []).length ? `<div class="card" style="margin-top:16px"><h2>Pre-listing radar</h2>${f.preListing.map((x) => `<p style="margin:0 0 6px"><b>${esc(x.symbol)}</b> <span class="dim">${esc(x.name)}</span><br><span class="small dim">B20 contract live, Chainlink feed reads ${esc(x.feedAnswer == null ? 'n/a' : Math.round(x.feedAnswer * 100) / 100)} (updated ${esc(x.feedUpdatedAt)}), ${x.rawSupply === '0' ? 'zero supply' : 'supply ' + esc(x.rawSupply)}, not in the public API yet.</span></p>`).join('')}</div>` : ''}</div></div>
<div class="grid" style="margin-top:16px"><div class="card"><h2>Brief <span class="tag">deterministic · every cycle</span></h2><div class="brief">${esc(c.brief?.text || 'No brief yet.')}</div>${c.brief?.prose ? `<h2 style="margin-top:16px">LLM prose <span class="tag">${esc(c.brief.prose.mode)} · ${esc(c.brief.prose.at || '')}</span></h2><div class="brief dim">${c.brief.prose.mode === 'llm-grounded' ? esc(c.brief.prose.text) : `Rejected: the model wrote ${esc((c.brief.prose.rejectedNumbers || []).join(', ') || 'a number')}, which ${(c.brief.prose.rejectedNumbers || []).length > 1 ? 'are' : 'is'} not in the facts above, so StockSentry published the deterministic brief instead.`}</div>` : ''}</div>
<div class="card"><h2>Plug it into your agent</h2><pre>// MCP (Streamable HTTP)
${esc(origin)}/mcp
tools: price_safety, list_tokens, ap_flows,
       recent_events, daily_brief, ask

curl ${esc(origin)}/api/safety/NVDAc
curl ${esc(origin)}/api/flows
curl -X POST ${esc(origin)}/api/subscribe \\
  -d '{"url":"https://you/hook","minSeverity":"high"}'</pre><p class="small dim">Atom feed: <a href="/feed.xml">/feed.xml</a> · <a href="/llms.txt">/llms.txt</a> · <a href="https://github.com/yayguru/stocksentry">source</a></p></div></div>
<footer>Data: Coinbase Tokenized Stocks API (public, read-only) and Base mainnet via public RPC (eth_call / eth_getLogs only). No wallet, no signing, no transactions. Research only, not investment advice, not an offer to buy or sell any security. Coinbase tokenized stocks are not available to US persons; StockSentry does not enable trading for anyone. Not affiliated with or endorsed by Coinbase, Base, Chainlink or any issuer.</footer>
</div><script>
async function ask(){const a=document.getElementById('answer');a.style.display='block';a.textContent='Thinking…';const r=await fetch('/api/ask',{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify({q:q.value})});const j=await r.json();a.textContent=j.text||j.error;}
function nextNy(dow){const d=new Date();for(let i=1;i<9;i++){const x=new Date(d.getTime()+i*864e5);if(x.getUTCDay()===dow){x.setUTCHours(17,0,0,0);return x.toISOString();}}}
async function check(s){const a=document.getElementById('answer');a.style.display='block';const sel=window.__at||'';const at=sel==='sat'?nextNy(6):sel==='tue'?nextNy(2):'';a.textContent='Reading Base mainnet for '+s+'…';const j=await (await fetch('/api/safety/'+encodeURIComponent(s)+(at?'?at='+encodeURIComponent(at):''))).json();a.textContent=j.error?j.error:((j.simulatedClock?'[simulated clock '+at.slice(0,16)+'Z, live onchain data]\\n':'')+j.symbol+': '+j.level+(j.price!=null?' at $'+j.price:'')+'\\n'+j.checks.map(c=>(c.status==='ok'?'✓ ':c.status==='note'?'· ':c.status==='warn'?'! ':'✗ ')+c.detail).join('\\n'));a.scrollIntoView({behavior:'smooth',block:'center'});}
</script></body></html>`;
}
