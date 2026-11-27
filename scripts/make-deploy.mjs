// Builds the Cloudflare API upload function (no secrets inside) for the Cloudflare MCP `execute` tool.
import fs from 'node:fs';
const code = fs.readFileSync('bundle/worker.js', 'utf8');
const fn = `async () => {
  const code = ${JSON.stringify(code)};
  const metadata = { main_module: 'worker.js', compatibility_date: '2026-11-01', bindings: [ { type: 'd1', name: 'DB', id: '2c6399ba-0926-4437-bad7-596e1b8634e2' }, { type: 'ai', name: 'AI' } ] };
  const form = new FormData();
  form.append('metadata', new Blob([JSON.stringify(metadata)], { type: 'application/json' }));
  form.append('worker.js', new Blob([code], { type: 'application/javascript+module' }), 'worker.js');
  const up = await cloudflare.request({ method: 'PUT', path: \`/accounts/\${accountId}/workers/scripts/stocksentry\`, body: form });
  const cron = await cloudflare.request({ method: 'PUT', path: \`/accounts/\${accountId}/workers/scripts/stocksentry/schedules\`, body: [{ cron: '*/5 * * * *' }] });
  const sub = await cloudflare.request({ method: 'POST', path: \`/accounts/\${accountId}/workers/scripts/stocksentry/subdomain\`, body: { enabled: true, previews_enabled: false } });
  return { ok: up.success, etag: up.result?.etag, cron: cron.result, sub: sub.success };
}`;
fs.writeFileSync('deploy-tmp/deploy.js', fn);
console.log('bytes', fn.length);
