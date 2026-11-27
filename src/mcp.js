// Minimal MCP server (Streamable HTTP, JSON responses). Lets any agent (Bankr, Claude, Cursor, an
// AgentKit bot) ask StockSentry before it prices, lends against, or trades a tokenized stock.
export const PROTOCOL = '2025-06-18';

export const TOOLS = [
  { name: 'price_safety', description: 'Live price-safety verdict for one Coinbase tokenized stock on Base (OK_TO_PRICE, CAUTION, DISPLAY_ONLY, DO_NOT_SETTLE, NO_FEED) with every check: Chainlink heartbeat vs the 24/5 market calendar, API vs onchain NAV, multiplier, scheduled corporate actions, B20 pauses, supply.', inputSchema: { type: 'object', properties: { symbol: { type: 'string', description: 'Ticker such as NVDAc, NVDA, or a 0x token address' } }, required: ['symbol'] } },
  { name: 'list_tokens', description: 'Search the tokenized-stock universe (symbol, name, address, supply, multiplier, verdict).', inputSchema: { type: 'object', properties: { query: { type: 'string' }, onlyWithFeed: { type: 'boolean' }, limit: { type: 'number' } } } },
  { name: 'ap_flows', description: 'Authorized-participant creations (mints) and redemptions (burns) over the last 24h, net per token, with USD notional where a NAV feed exists.', inputSchema: { type: 'object', properties: { symbol: { type: 'string' } } } },
  { name: 'recent_events', description: 'Events detected by the agent: NEW_LISTING, FIRST_MINT, CREATION, REDEMPTION, MULTIPLIER_SCHEDULED, MULTIPLIER_APPLIED, PAUSE_CHANGED, SAFETY_CHANGED, ANNOUNCEMENT.', inputSchema: { type: 'object', properties: { hours: { type: 'number' }, type: { type: 'string' } } } },
  { name: 'daily_brief', description: 'Latest research brief built only from observed data.', inputSchema: { type: 'object', properties: {} } },
  { name: 'ask', description: 'Plain-English question about tokenized stocks on Base, routed to the tools above.', inputSchema: { type: 'object', properties: { question: { type: 'string' } }, required: ['question'] } },
];

export async function handleMcp(msg, tools) {
  const reply = (result) => ({ jsonrpc: '2.0', id: msg.id, result });
  const fail = (code, message) => ({ jsonrpc: '2.0', id: msg.id ?? null, error: { code, message } });
  if (!msg || msg.jsonrpc !== '2.0' || typeof msg.method !== 'string') return fail(-32600, 'Invalid Request');
  if (msg.id === undefined) return null; // notification
  switch (msg.method) {
    case 'initialize':
      return reply({ protocolVersion: PROTOCOL, capabilities: { tools: { listChanged: false } }, serverInfo: { name: 'stocksentry', version: '0.1.0' }, instructions: 'Call price_safety before pricing, lending against, liquidating or settling any Coinbase tokenized stock on Base. Research only; StockSentry never trades.' });
    case 'ping':
      return reply({});
    case 'tools/list':
      return reply({ tools: TOOLS });
    case 'tools/call': {
      const { name, arguments: args = {} } = msg.params || {};
      const fn = tools[name];
      if (!fn) return fail(-32602, `Unknown tool: ${name}`);
      try {
        const out = await fn(args);
        return reply({ content: [{ type: 'text', text: typeof out === 'string' ? out : JSON.stringify(out, null, 2) }], structuredContent: typeof out === 'object' ? out : undefined, isError: false });
      } catch (e) {
        return reply({ content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true });
      }
    }
    default:
      return fail(-32601, `Method not found: ${msg.method}`);
  }
}
