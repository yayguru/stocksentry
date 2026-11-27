// Three real cycles (mint scan, burn scan, corporate scan) against live data with a local SQLite D1.
import { fakeD1 } from '../test/fake-d1.mjs';
import { Store } from '../src/store.js';
import { runCycle } from '../src/agent.js';
import { renderPage } from '../src/ui.js';
import { answer } from '../src/ask.js';
import fs from 'node:fs';
const store = new Store(fakeD1());
for (let i = 0; i < 3; i++) { const r = await runCycle({ store }); console.log(JSON.stringify(r.meta)); }
const ctx = { tokens: await store.get('tokens'), verdicts: await store.get('verdicts'), brief: await store.get('brief'), flows: await store.get('flows24h'), events: await store.events(), lastRun: await store.get('lastRun') };
console.log('\n' + ctx.brief.text + '\n');
for (const q of ['Is TSLAc safe to price right now?', 'Biggest creations and redemptions today?', 'Which tokens have no price feed?', 'Any new listings this week?', 'Which stocks had dividends or splits?']) console.log('Q:', q, '\nA:', answer(q, ctx).text, '\n');
fs.mkdirSync('preview', { recursive: true });
fs.writeFileSync('preview/index.html', renderPage(ctx, 'https://stocksentry.example'));
