import { getLaunch } from './launch.mjs';
import { listProposals, listChanges, adAccount } from './proposals.mjs';
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const words = (s) => esc(String(s).replace(/_/g, ' '));
function show(v) {
  if (v === null || typeof v !== 'object') return esc(v);
  if (Array.isArray(v)) return `<ul>${v.map((x) => `<li>${show(x)}</li>`).join('')}</ul>`;
  return `<dl>${Object.entries(v).map(([k, x]) => `<dt>${words(k)}</dt><dd>${show(x)}</dd>`).join('')}</dl>`;
}
const page = (body) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width"><title>Launch Relay review</title><style>
body{font:16px/1.5 system-ui,sans-serif;max-width:54rem;margin:2rem auto;padding:0 1rem;color:#0b1238;background:#f6f3f4}section{background:#fff;border:1px solid #ddd5db;border-radius:8px;padding:1rem 1.25rem;margin:1rem 0}
h1{font-size:1.6rem}h2{font-size:1.15rem;margin:2rem 0 .5rem}h3{font-size:1rem;margin:0 0 .5rem}dl{margin:0;display:grid;grid-template-columns:minmax(7rem,auto) 1fr;gap:.15rem .9rem}dt{color:#4d5172}dd{margin:0;overflow-wrap:anywhere}ul{margin:0;padding-left:1.1rem}
button,input{font:inherit;padding:.45rem .9rem;border-radius:6px;border:1px solid #4d5172;background:#fff;color:inherit}button[value=approve],button.go{background:#0b3a8c;border-color:#0b3a8c;color:#fff}form{display:flex;flex-wrap:wrap;gap:.5rem;margin-top:1rem}input{flex:1 1 14rem}table{border-collapse:collapse;width:100%}td,th{text-align:left;padding:.3rem .5rem;border-bottom:1px solid #ddd5db;vertical-align:top}</style>${body}</html>`;
export const loginPage = (msg = '') => page(`<h1>Launch Relay review</h1><section><p>${esc(msg) || 'Sign in to approve or reject what the agent has drafted.'}</p><form method="post" action="/review/login"><input name="who" placeholder="Your name" required><input name="key" type="password" placeholder="Review key" required><button class="go">Sign in</button></form></section>`);

export async function reviewPage(db, who) {
  const [launch, proposals, log, ads] = [await getLaunch(db), await listProposals(db), await listChanges(db), await adAccount(db)];
  const buttons = (kind, id, list) => `<form method="post" action="/review/decide"><input type="hidden" name="kind" value="${kind}"><input type="hidden" name="id" value="${esc(id)}"><input name="note" placeholder="Note for the team (optional)">${list.map(([v, t]) => `<button name="decision" value="${v}">${t}</button>`).join('')}</form>`;
  const waiting = launch.stages.filter((s) => s.status === 'waiting for approval');
  const pending = proposals.filter((p) => p.status === 'pending');
  const decided = launch.stages.filter((s) => s.status === 'approved' && s.stage !== 'brief');
  return page(`<h1>Launch Relay review</h1><p>Signed in as ${esc(who)}. Panelwick is a fictional company and the ad account is simulated.</p>
<h2>Waiting for you</h2>${waiting.map((s) => `<section><h3>${words(s.stage)} (${esc(s.owner)})</h3>${show(s.content)}${buttons('stage', s.stage, [['approve', 'Approve'], ['changes', 'Ask for changes']])}</section>`).join('')}
${pending.map((p) => `<section><h3>Proposal ${p.id}: ${words(p.type)}</h3><p>${esc(p.reason)}</p>${show(p.params)}<h3 style="margin-top:1rem">Evidence</h3>${show(p.evidence)}${buttons('proposal', p.id, [['approve', 'Approve and apply'], ['reject', 'Reject']])}</section>`).join('')}${waiting.length + pending.length ? '' : '<section>Nothing is waiting.</section>'}
<h2>Approved stages</h2>${decided.map((s) => `<section><h3>${words(s.stage)}</h3><p>${esc(s.note)}</p>${buttons('stage', s.stage, [['changes', 'Reopen']])}</section>`).join('') || '<section>None yet.</section>'}
<h2>Applied changes</h2>${proposals.filter((p) => p.status === 'applied').map((p) => `<section><h3>Proposal ${p.id}: ${words(p.type)}</h3>${show(p.params)}${buttons('proposal', p.id, [['undo', 'Undo']])}</section>`).join('') || '<section>None yet.</section>'}
<h2>Change log</h2><section><table><tr><th>When<th>Who<th>What<th>Before<th>After</tr>${log.map((l) => `<tr><td>${esc(l.at.slice(0, 16).replace('T', ' '))}<td>${esc(l.who)}<td>${words(l.what)}<td>${show(JSON.parse(l.before))}<td>${show(JSON.parse(l.after))}</tr>`).join('')}</table></section>
<h2>Ad account now</h2><section><table><tr><th>Campaign<th>Daily budget</tr>${ads.budgets.map((b) => `<tr><td>${esc(b.label)}<td>$${b.daily_budget}</tr>`).join('')}</table></section>`);
}
