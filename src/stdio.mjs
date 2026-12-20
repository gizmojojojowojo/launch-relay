// The MCP server for Claude Desktop or Claude Code on your own computer.
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { fileURLToPath } from 'node:url';
import { buildServer } from './mcp.mjs';
import { local } from './db.mjs';
const db = await local(process.env.RELAY_DB ?? fileURLToPath(new URL('../relay.db', import.meta.url)));
await buildServer(db, process.env).connect(new StdioServerTransport());
