import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { local } from '../src/db.mjs';
import { buildServer } from '../src/mcp.mjs';
import { handle } from '../src/http.mjs';
import { channelReport, traceFigure, checkReadout } from '../src/report.mjs';
import { score, verifyQuotes } from '../src/leads.mjs';
import { saveStage, decideStage, getLaunch } from '../src/launch.mjs';
import { propose, decideProposal, adAccount, listChanges } from '../src/proposals.mjs';

const csv = (n) => readFileSync(new URL(`../data/raw/${n}.csv`, import.meta.url), 'utf8').trim().split('\n').slice(1);
const near = (a, b) => assert.ok(Math.abs(a - b) < 0.02, `${a} vs ${b}`);

test('report totals tie back to the raw files', async () => {
  const { total } = await channelReport(await local());
  const google = csv('google_ads').reduce((s, l) => s + Number(l.split(',')[3]) / 1e6, 0);
  const seen = new Set(); // computed outside SQL: drop the id, keep one copy of each row
  const li = csv('linkedin_ads').reduce((s, l) => { const k = l.slice(l.indexOf(',') + 1); if (seen.has(k)) return s; seen.add(k); return s + Number(l.split(',')[4].replace('$', '')); }, 0);
  near(total.spend, Math.round((google + li + 7700) * 100) / 100);
  assert.equal(total.crm_leads, csv('crm_leads').filter((l) => !l.includes('@panelwick.example')).length);
});
test('an unmapped campaign stays in the totals and is reported', async () => {
  const r = await channelReport(await local());
  assert.ok(r.rows.some((x) => x.label === 'Unmapped campaign' && x.spend > 0));
  assert.ok(r.issues.some((x) => x.detail.includes('Retarget')));
});
test('a traced figure equals the reported figure', async () => {
  const db = await local(), r = await channelReport(db);
  for (const row of r.rows.filter((x) => x.label !== 'Unmapped campaign')) for (const m of ['spend', 'crm_leads', 'sqls']) near((await traceFigure(db, { label: row.label, metric: m })).total, row[m]);
});
test('readout check passes real figures and flags invented ones', async () => {
  const db = await local(), row = (await channelReport(db)).rows.find((x) => x.label === 'Search: non-brand');
  assert.equal((await checkReadout(db, { text: `Non-brand search spent $${row.spend.toLocaleString('en-US')} for ${row.sqls} qualified leads since November 2.` })).ok, true);
  const flagged = async (text) => (await checkReadout(db, { text })).unsupported.map((u) => u.number);
  assert.deepEqual(await flagged('We won 987 customers, up 40%.'), ['987', '40%']);
  // 31 is in the report, but not for this campaign.
  assert.deepEqual(await flagged('Non-brand search brought 31 qualified leads.'), ['31']);
});
test('a signal without a real quote is dropped', () => {
  const { signals, dropped } = verifyQuotes('We run 15 a month.', { intent: 'buying', use_case: 'other', timeline: 'now', volume: 50, quotes: { intent: 'ready to buy', volume: '15 a month' } });
  assert.deepEqual(dropped, ['intent', 'timeline', 'volume']);
  assert.equal(signals.intent, 'learning');
});
test('a vendor scores zero intent however good the company looks', () => {
  assert.equal(score({ title: 'Head of Research', employees: 5000 }, { intent: 'vendor', use_case: 'not_a_buyer', timeline: 'now', volume: 100 }).route, 'not_a_lead');
});

const positioning = { one_liner: 'Interviews without the calendar', messages: [{ id: 'M1', audience: 'Research leads', message: 'Finished answers in a median of 2 days', proof_ids: ['P2'] }, { id: 'M2', audience: 'Marketers', message: 'Transcripts ready when the participant finishes', proof_ids: ['P3'] }] };
test('a launch moves one approved stage at a time', async () => {
  const db = await local();
  await assert.rejects(saveStage(db, { stage: 'creative_brief', content: {} }), /not approved/);
  const bad = structuredClone(positioning); bad.messages[0].proof_ids = ['P9'];
  assert.match((await saveStage(db, { stage: 'positioning', content: bad })).fix[0], /P9/);
  assert.equal((await saveStage(db, { stage: 'positioning', content: positioning })).saved, true);
  await decideStage(db, { stage: 'positioning', decision: 'approve', who: 'Ana' });
  assert.equal((await getLaunch(db)).next_stage, 'creative_brief');
  await assert.rejects(saveStage(db, { stage: 'positioning', content: positioning }), /already approved/);
});
test('budget changes obey the limits, apply on approval and can be undone', async () => {
  const db = await local(), p = { from_campaign: 'async_li_marketers', to_campaign: 'async_search_nb', dollars_per_day: 60 };
  const go = (dollars_per_day) => propose(db, { type: 'shift_budget', params: { ...p, dollars_per_day }, reason: 'cost per qualified lead' });
  assert.match((await go(200)).fix[0], /most you can move at once is \$60/);
  const { id } = await go(60);
  const of = async (k) => (await adAccount(db)).budgets.find((b) => b.campaign_key === k).daily_budget;
  assert.equal(await of('async_search_nb'), 220);
  await decideProposal(db, { id, decision: 'approve', who: 'Ana' });
  assert.deepEqual([await of('async_li_marketers'), await of('async_search_nb')], [240, 280]);
  await assert.rejects(decideProposal(db, { id, decision: 'approve', who: 'Ana' }), /already applied/);
  assert.match((await go(10)).fix[0], /last 7 days/);
  await decideProposal(db, { id, decision: 'undo', who: 'Ana' });
  assert.equal(await of('async_li_marketers'), 300);
  assert.equal((await listChanges(db)).length, 2);
});
test('a proposal that stopped being safe is blocked at approval', async () => {
  const db = await local();
  const a = await propose(db, { type: 'pause_creative', params: { creative: 'mkt-ebook' }, reason: 'weak leads' });
  const b = await propose(db, { type: 'pause_creative', params: { creative: 'mkt-demo-clip' }, reason: 'low volume' });
  await decideProposal(db, { id: a.id, decision: 'approve', who: 'Ana' });
  assert.equal((await decideProposal(db, { id: b.id, decision: 'approve', who: 'Ana' })).status, 'blocked');
});
test('the MCP server has no way to approve', async () => {
  const [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: 't', version: '1' });
  await Promise.all([buildServer(await local()).connect(a), client.connect(b)]);
  const names = (await client.listTools()).tools.map((t) => t.name);
  assert.equal(names.length, 15);
  assert.ok(!names.some((n) => /approve|apply|decide/.test(n)));
  assert.equal((await client.callTool({ name: 'record_lead_signals', arguments: { id: 'nope', intent: 'spam', use_case: 'other', timeline: 'now', volume: null, quotes: { intent: 'x' } } })).isError, true);
});
test('the web routes keep the agent and the reviewer apart', async () => {
  const db = await local(), env = { TEAM_TOKEN: 'team', REVIEW_KEY: 'review' }, U = 'http://x';
  const form = (o) => ({ method: 'POST', body: new URLSearchParams(o) });
  assert.equal((await handle(new Request(`${U}/api/report`), db, env)).status, 401);
  assert.equal((await handle(new Request(`${U}/api/report`, { headers: { authorization: 'Bearer team' } }), db, env)).status, 200);
  assert.equal((await handle(new Request(`${U}/review/login`, form({ who: 'Ana', key: 'team' })), db, env)).status, 401);
  assert.equal((await handle(new Request(`${U}/review/decide`, { ...form({}), headers: { authorization: 'Bearer team' } }), db, env)).status, 401);
  const ok = await handle(new Request(`${U}/review/login`, form({ who: 'Ana', key: 'review' })), db, env);
  const cookie = ok.headers.get('set-cookie').split(';')[0];
  assert.match(await (await handle(new Request(`${U}/review`, { headers: { cookie } }), db, env)).text(), /Signed in as Ana/);
  assert.match(await (await handle(new Request(`${U}/review`, { headers: { cookie: cookie.replace('Ana', 'Bob') } }), db, env)).text(), /Sign in to approve/);
});
test('HubSpot calls carry the right fields, skip non-buyers and never send', async () => {
  const { createServer } = await import('node:http'), { saveScore, emailDraft } = await import('../src/hubspot.mjs');
  const seen = [], srv = createServer(async (q, s) => { let b = ''; for await (const c of q) b += c; seen.push([q.url, JSON.parse(b), q.headers.authorization]); s.setHeader('content-type', 'application/json'); s.end('{"id":"77"}'); }).listen(0);
  const env = { HUBSPOT_TOKEN: 'x', HUBSPOT_URL: `http://127.0.0.1:${srv.address().port}` }, r = { email: 'a@b.example', name: 'Ana Ruiz Diaz', company: 'B', fit: 40, intent: 30, route: 'sales_now', reasons: ['+20 role'] };
  assert.equal(await saveScore(env, r), 'saved');
  assert.equal(await saveScore(env, { ...r, route: 'not_a_lead' }), 'skipped');
  assert.equal(await saveScore({}, r), 'skipped');
  assert.match(await emailDraft(env)({ campaign: 'async_nurture', subject: 'Hello' }), /draft 77 created/);
  srv.close();
  assert.deepEqual(seen.map((x) => x[0]), ['/crm/v3/objects/contacts/batch/upsert', '/marketing/v3/emails']);
  assert.equal(seen[0][1].inputs[0].properties.lastname, 'Ruiz Diaz');
});
