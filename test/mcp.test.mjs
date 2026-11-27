import test from 'node:test';
import assert from 'node:assert/strict';
import { handleMcp, TOOLS } from '../src/mcp.js';

test('MCP initialize, list, call, errors', async () => {
  const tools = { daily_brief: async () => ({ text: 'hi' }) };
  const init = await handleMcp({ jsonrpc: '2.0', id: 1, method: 'initialize', params: {} }, tools);
  assert.equal(init.result.serverInfo.name, 'stocksentry');
  const list = await handleMcp({ jsonrpc: '2.0', id: 2, method: 'tools/list' }, tools);
  assert.equal(list.result.tools.length, TOOLS.length);
  const call = await handleMcp({ jsonrpc: '2.0', id: 3, method: 'tools/call', params: { name: 'daily_brief', arguments: {} } }, tools);
  assert.equal(call.result.structuredContent.text, 'hi');
  assert.equal(await handleMcp({ jsonrpc: '2.0', method: 'notifications/initialized' }, tools), null);
  assert.equal((await handleMcp({ jsonrpc: '2.0', id: 4, method: 'nope' }, tools)).error.code, -32601);
});
