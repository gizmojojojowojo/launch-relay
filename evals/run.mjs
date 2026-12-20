// Has a Claude model read the 30 sample messages, then scores it field by field against the answer key.
// Run: ANTHROPIC_API_KEY=... npm run eval
import { readFileSync, writeFileSync } from 'node:fs';
import { local } from '../src/db.mjs';
import { RUBRIC, READ_TOOL, recordSignals } from '../src/leads.mjs';
const model = process.env.MODEL ?? 'claude-haiku-5-5', apiKey = process.env.ANTHROPIC_API_KEY;
if (!apiKey) { console.error('Set ANTHROPIC_API_KEY to run this.'); process.exit(1); }
const key = JSON.parse(readFileSync(new URL('answer_key.json', import.meta.url))), db = await local();
const hit = { intent: 0, use_case: 0, timeline: 0, volume: 0, route: 0 }, misses = [], started = Date.now();
let tokensIn = 0, tokensOut = 0, dropped = 0;
for (const k of key) {
  const [l] = await db.all('SELECT * FROM inbox_lead WHERE id = ?', k.id);
  const res = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers: { 'x-api-key': apiKey, 'anthropic-version': '2023-06-01', 'content-type': 'application/json' }, body: JSON.stringify({ model, max_tokens: 500, system: RUBRIC, tools: [READ_TOOL], tool_choice: { type: 'tool', name: 'record' }, messages: [{ role: 'user', content: `Job title: ${l.title ?? 'not given'}\nMessage:\n${l.message}` }] }) });
  if (!res.ok) throw new Error(`${res.status} ${await res.text()}`);
  const d = await res.json(), got = d.content.find((c) => c.type === 'tool_use').input;
  tokensIn += d.usage.input_tokens; tokensOut += d.usage.output_tokens;
  const r = await recordSignals(db, k.id, got); dropped += r.dropped_signals.length;
  for (const f of Object.keys(hit)) { const v = f === 'route' ? r.route : got[f] ?? null; if (v === k[f]) hit[f]++; else misses.push({ id: k.id, field: f, expected: k[f], got: v }); }
}
const out = { model, date: new Date().toISOString().slice(0, 10), leads: key.length, correct: hit, dropped_quotes: dropped, tokens: { in: tokensIn, out: tokensOut }, seconds: Math.round((Date.now() - started) / 1000), misses };
writeFileSync(new URL('last_run.json', import.meta.url), JSON.stringify(out, null, 1));
console.table(hit); console.log(out);
