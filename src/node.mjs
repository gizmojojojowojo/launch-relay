// Local server: the review page and the API on http://localhost:8787
import { createServer } from 'node:http';
import { randomBytes } from 'node:crypto';
import { handle } from './http.mjs';
import { local } from './db.mjs';
const env = { ...process.env }, port = Number(env.PORT ?? 8787);
env.TEAM_TOKEN ??= randomBytes(12).toString('hex');
env.REVIEW_KEY ??= randomBytes(6).toString('hex');
const db = await local(env.RELAY_DB ?? 'relay.db');
createServer(async (q, s) => {
  const chunks = []; for await (const c of q) chunks.push(c);
  const r = await handle(new Request(`http://${q.headers.host}${q.url}`, { method: q.method, headers: q.headers, body: chunks.length ? Buffer.concat(chunks) : undefined }), db, env).catch((e) => Response.json({ error: e.message }, { status: 500 }));
  s.writeHead(r.status, Object.fromEntries(r.headers)); s.end(Buffer.from(await r.arrayBuffer()));
}).listen(port, '127.0.0.1', () => console.log(`Review page  http://localhost:${port}/review\nReview key   ${env.REVIEW_KEY}\nTeam token   ${env.TEAM_TOKEN}`));
