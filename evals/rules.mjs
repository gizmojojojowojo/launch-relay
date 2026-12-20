// Runs the answer key's own signals through the scoring rules. This checks the rules, with no model involved.
import { readFileSync } from 'node:fs';
import { local } from '../src/db.mjs';
import { score } from '../src/leads.mjs';
const key = JSON.parse(readFileSync(new URL('answer_key.json', import.meta.url)));
const db = await local(); let ok = 0;
for (const k of key) { const [l] = await db.all('SELECT * FROM inbox_lead WHERE id = ?', k.id); const r = score(l, k); if (r.route === k.route) ok++; else console.log(k.id, l.title, `expected ${k.route}, rules gave ${r.route} (${r.fit}+${r.intent})`); }
console.log(`Route: ${ok} of ${key.length}`);
