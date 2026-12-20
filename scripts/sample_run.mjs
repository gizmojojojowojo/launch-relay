// One full pass through the tools: what an agent drafts, what a person approves.
// Every step goes through the MCP server, and the result is saved to data/sample_run.json.
import { writeFileSync } from 'node:fs';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { local } from '../src/db.mjs';
import { buildServer } from '../src/mcp.mjs';
import { decideStage } from '../src/launch.mjs';
import { decideProposal } from '../src/proposals.mjs';

const db = await local(), [a, b] = InMemoryTransport.createLinkedPair(), client = new Client({ name: 'sample', version: '1' });
await Promise.all([buildServer(db).connect(a), client.connect(b)]);
const call = async (name, args = {}) => { const r = await client.callTool({ name, arguments: args }); if (r.isError) throw new Error(`${name}: ${r.content[0].text}`); return JSON.parse(r.content[0].text); };
const ok = (r) => { if (r.saved === false || r.accepted === false || r.ok === false) throw new Error(JSON.stringify(r)); return r; };

const stages = {
  positioning: { one_liner: 'Interview customers without booking a single call.', messages: [
    { id: 'M1', audience: 'Research leads', message: 'Get finished answers in days. The beta median was 2.', proof_ids: ['P2'] },
    { id: 'M2', audience: 'Research leads', message: 'Already used for real studies: 1,120 interviews across 31 beta teams.', proof_ids: ['P1'] },
    { id: 'M3', audience: 'Marketers', message: 'Customer quotes you can use right away, because the transcript is ready when the customer finishes.', proof_ids: ['P3'] } ] },
  creative_brief: { tone: 'Calm and specific. Talk about the week a researcher gets back.', assets: [
    { id: 'A1', type: 'landing_page', message_id: 'M1', audience: 'Research leads', what_it_must_do: 'Show an invite turning into a finished answer, then ask for a demo', format: 'One page, one 40 second clip, one form', avoid: 'HIPAA claims. Eligibility is not confirmed.' },
    { id: 'A2', type: 'ad', message_id: 'M1', audience: 'People searching for interview tools', what_it_must_do: 'Match the search and send people to A1', format: 'Three headlines, two descriptions', avoid: 'Naming competitors' },
    { id: 'A3', type: 'ad', message_id: 'M3', audience: 'Marketers', what_it_must_do: 'Show one real use: a quote pulled from a transcript', format: 'Single image, headline under 70 characters', avoid: 'Offering an ebook. It brings readers, not buyers.' },
    { id: 'A4', type: 'event', message_id: 'M2', audience: 'Research leads', what_it_must_do: 'Let a beta team show their study live', format: '40 minute webinar with 15 minutes of questions', avoid: 'A product tour' },
    { id: 'A5', type: 'email', message_id: 'M2', audience: 'Open prospects and customers', what_it_must_do: 'Invite them to the webinar or a demo', format: 'Under 120 words, one link', avoid: 'More than one ask' } ] },
  channel_plan: { lines: [
    { channel: 'paid', campaign: 'Search: non-brand and brand', asset_ids: ['A2', 'A1'], budget_per_day: 260, success_measure: 'Cost per sales-qualified lead' },
    { channel: 'paid', campaign: 'LinkedIn: researchers and marketers', asset_ids: ['A3', 'A1'], budget_per_day: 560, success_measure: 'Cost per sales-qualified lead, reviewed after 14 days' },
    { channel: 'event', campaign: 'Webinar', asset_ids: ['A4'], budget_per_day: 0, success_measure: 'Sales-qualified leads within 3 weeks' },
    { channel: 'email', campaign: 'Launch sends and nurture', asset_ids: ['A5'], budget_per_day: 0, success_measure: 'Clicks, then sales-qualified leads' },
    { channel: 'organic', campaign: 'Launch pages', asset_ids: ['A1'], budget_per_day: 0, success_measure: 'Leads from /async' } ] },
};
for (const [stage, content] of Object.entries(stages)) { ok(await call(`save_${stage}`, { content })); await decideStage(db, { stage, decision: 'approve', who: 'Sample reviewer' }); }

const q = (intent, use_case, timeline, volume, quotes) => ({ intent, use_case, timeline, volume, quotes });
const reads = {
  L01: q('buying', 'async_interviews', 'now', 60, { intent: 'Can we get a demo and pricing for 8 seats this week?', timeline: 'before our January study kicks off', volume: 'about 60 interviews a month' }),
  L08: q('evaluating', 'async_interviews', 'later', null, { intent: 'Interesting', timeline: 'not looking until next fall' }),
  L06: q('vendor', 'not_a_buyer', 'unknown', null, { intent: 'we help SaaS companies like yours book 30% more meetings' }),
  L04: q('buying', 'live_interviews', 'now', 5, { intent: 'something I can just sign up for with a card today', timeline: 'today', volume: 'Maybe 5 calls a month' }),
  L29: q('evaluating', 'async_interviews', 'quarter', null, { intent: 'what is the difference between Async and the normal product', timeline: 'Thinking about Q1' }),
  L10: q('support', 'not_a_buyer', 'now', null, { intent: 'Two of our participants never got their calendar invites yesterday', timeline: 'Please help asap' }),
};
const inbox = (await call('new_leads', { limit: 30 })).leads, leads = [];
for (const [id, s] of Object.entries(reads)) leads.push({ ...inbox.find((l) => l.id === id), read: s, result: await call('record_lead_signals', { id, ...s }) });

const report = await call('channel_report', { group_by: 'campaign' }), weekly = await call('channel_report', { group_by: 'week' });
const row = (l) => report.rows.find((r) => r.label === l), usd = (n) => `$${Math.round(n).toLocaleString('en-US')}`;
const nb = row('Search: non-brand'), mk = row('LinkedIn: marketers'), web = row('Webinar'), un = report.rows.find((r) => r.label === 'Unmapped campaign' && r.spend);
const readout = `Non-brand search and the webinar are doing the work. Non-brand search brought ${nb.sqls} qualified leads at ${usd(nb.cost_per_sql)} each. The webinar brought ${web.sqls} at ${usd(web.cost_per_sql)} each.
The LinkedIn marketers campaign is not. LinkedIn reports ${mk.platform_leads} leads from marketers, ${mk.crm_leads} reached the CRM and ${mk.sqls} were qualified, for ${usd(mk.spend)}.
Decision: move budget from LinkedIn marketers to non-brand search and look again after two weeks.
Watch the data: an unmapped retargeting campaign has spent ${usd(un.spend)}, and leads with no UTM are not credited to any channel.`;
const check = ok(await call('check_readout', { text: readout }));

const change = { from_campaign: 'async_li_marketers', to_campaign: 'async_search_nb' };
const refused = await call('propose_budget_shift', { ...change, dollars_per_day: 150, reason: 'Marketers campaign is not producing qualified leads' });
const proposal = ok(await call('propose_budget_shift', { ...change, dollars_per_day: 60, reason: `LinkedIn marketers costs ${usd(mk.cost_per_sql)} per qualified lead. Non-brand search costs ${usd(nb.cost_per_sql)}. Reverse this if non-brand search passes $600 per qualified lead over the next 14 days.` }));
const applied = await decideProposal(db, { id: proposal.id, decision: 'approve', who: 'Sample reviewer', note: 'Agreed. Review on January 4.' });
const traces = {};
for (const label of ['Search: non-brand', 'Search: brand', 'LinkedIn: researchers', 'LinkedIn: marketers']) traces[label] = { platform_leads: await call('trace_figure', { label, metric: 'platform_leads' }), sqls: await call('trace_figure', { label, metric: 'sqls' }) };

writeFileSync(new URL('../data/sample_run.json', import.meta.url), JSON.stringify({ brief: (await call('get_launch')).stages[0].content, stages, leads, report, weekly, readout, check, refused, proposal, applied, traces, log: (await call('list_proposals')).change_log }, null, 1));
console.log(readout, '\n', check, refused, applied); leads.forEach((l) => console.log(l.id, l.result.fit, l.result.intent, l.result.route, l.result.dropped_signals));
process.exit(0);
