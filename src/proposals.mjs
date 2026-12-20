import { z } from 'zod';
import guard from '../config/guardrails.json' with { type: 'json' };
const now = () => new Date().toISOString();

export const CHANGES = {
  shift_budget: z.object({ from_campaign: z.string(), to_campaign: z.string(), dollars_per_day: z.number().positive() }),
  pause_creative: z.object({ creative: z.string() }),
  upload_creative: z.object({ campaign: z.string(), name: z.string().min(1).max(40), headline: z.string().min(1), body: z.string().min(1) }),
  email_draft: z.object({ campaign: z.string(), subject: z.string().min(1), preview: z.string(), body: z.string().min(1), audience: z.string() }),
};

async function evidenceFor(db, key) {
  const [r] = await db.all(`SELECT label, ROUND(SUM(spend), 2) AS spend, SUM(platform_leads) AS platform_leads, SUM(crm_leads) AS crm_leads, SUM(sqls) AS sqls,
    ROUND(SUM(spend) / NULLIF(SUM(sqls), 0), 2) AS cost_per_sql, (SELECT COUNT(DISTINCT day) FROM fact_mapped f WHERE f.campaign_key = p.campaign_key AND f.spend > 0) AS days
    FROM channel_performance p WHERE campaign_key = ? GROUP BY campaign_key, label`, key);
  return r;
}

// Returns the problems with a change, the evidence for it, and the statements that would apply it.
async function plan(db, type, p) {
  const bad = [], evidence = {}, apply = [];
  let before = null, after = null;
  const campaign = async (k) => { const [c] = await db.all('SELECT * FROM campaign_map WHERE campaign_key = ?', k); if (!c) bad.push(`No campaign called "${k}"`); return c; };
  const words = (t) => guard.blocked_phrases.filter((w) => t.toLowerCase().includes(w)).forEach((w) => bad.push(`Blocked phrase: "${w}"`));
  const longest = (name, v, max) => { if (v.length > max) bad.push(`${name} is ${v.length} characters. The limit is ${max}.`); };

  if (type === 'shift_budget') {
    const [a] = await db.all('SELECT * FROM ad_budget WHERE campaign_key = ?', p.from_campaign), [b] = await db.all('SELECT * FROM ad_budget WHERE campaign_key = ?', p.to_campaign);
    if (!a || !b || p.from_campaign === p.to_campaign) return { bad: ['Both campaigns must be different paid campaigns with a budget'] };
    for (const k of [p.from_campaign, p.to_campaign]) {
      const e = (evidence[k] = await evidenceFor(db, k));
      if (e.days < guard.min_days_of_data || e.spend < guard.min_spend_to_judge) bad.push(`${e.label} has ${e.days} days and $${e.spend} of spend. Wait for ${guard.min_days_of_data} days and $${guard.min_spend_to_judge}.`);
    }
    const max = a.daily_budget * guard.max_budget_shift_share;
    if (p.dollars_per_day > max) bad.push(`$${p.dollars_per_day} is more than ${guard.max_budget_shift_share * 100}% of the current $${a.daily_budget} a day. The most you can move at once is $${Math.floor(max)}.`);
    const last = await db.all("SELECT at FROM change_log JOIN proposal ON proposal.id = proposal_id WHERE type = 'shift_budget' AND status = 'applied' AND (json_extract(params, '$.from_campaign') = ? OR json_extract(params, '$.to_campaign') = ?) AND at > ?", p.from_campaign, p.from_campaign, new Date(Date.now() - 7 * 86400000).toISOString());
    if (last.length) bad.push('This campaign already had a budget change in the last 7 days');
    before = { [p.from_campaign]: a.daily_budget, [p.to_campaign]: b.daily_budget };
    after = { [p.from_campaign]: a.daily_budget - p.dollars_per_day, [p.to_campaign]: b.daily_budget + p.dollars_per_day };
    const set = (o) => Object.entries(o).map(([k, v]) => ['UPDATE ad_budget SET daily_budget = ? WHERE campaign_key = ?', v, k]);
    apply.push(...set(after));
  }
  if (type === 'pause_creative') {
    const [c] = await db.all('SELECT * FROM ad_creative WHERE name = ?', p.creative);
    if (c?.status !== 'active') return { bad: [`No active creative called "${p.creative}"`] };
    const [{ n }] = await db.all("SELECT COUNT(*) AS n FROM ad_creative WHERE campaign_key = ? AND status = 'active'", c.campaign_key);
    if (n - 1 < guard.min_active_creatives) bad.push(`Pausing this would leave ${n - 1} active. Keep at least ${guard.min_active_creatives}.`);
    evidence.creatives = await db.all('SELECT creative, ROUND(SUM(spend), 2) AS spend, SUM(clicks) AS clicks, SUM(leads) AS platform_leads FROM stg_linkedin WHERE creative IN (SELECT name FROM ad_creative WHERE campaign_key = ?) GROUP BY creative', c.campaign_key);
    before = { [p.creative]: 'active' }; after = { [p.creative]: 'paused' };
    apply.push(["UPDATE ad_creative SET status = 'paused' WHERE name = ?", p.creative]);
  }
  if (type === 'upload_creative') {
    const c = await campaign(p.campaign);
    if (c && c.channel !== 'paid') bad.push(`${c.label} is not a paid campaign`);
    longest('Headline', p.headline, guard.creative.headline_max); longest('Body', p.body, guard.creative.body_max); words(`${p.headline} ${p.body}`);
    if ((await db.all('SELECT 1 FROM ad_creative WHERE name = ?', p.name)).length) bad.push(`A creative called "${p.name}" already exists`);
    before = {}; after = { [p.name]: 'active' };
    apply.push(["INSERT INTO ad_creative (name, campaign_key, headline, body, status) VALUES (?, ?, ?, ?, 'active')", p.name, p.campaign, p.headline, p.body]);
  }
  if (type === 'email_draft') {
    const c = await campaign(p.campaign);
    if (c && c.channel !== 'email') bad.push(`${c.label} is not an email campaign`);
    longest('Subject', p.subject, guard.email.subject_max); longest('Preview text', p.preview, guard.email.preview_max); words(`${p.subject} ${p.preview} ${p.body}`);
    before = {}; after = { draft: p.subject };
    apply.push(['INSERT INTO email_draft (campaign_key, subject, preview, body, audience) VALUES (?, ?, ?, ?, ?)', p.campaign, p.subject, p.preview, p.body, p.audience]);
  }
  return { bad, evidence, before, after, apply };
}

export async function propose(db, { type, params, reason }) {
  if (!CHANGES[type]) throw new Error(`type must be one of: ${Object.keys(CHANGES).join(', ')}`);
  const parsed = CHANGES[type].safeParse(params);
  if (!parsed.success) return { accepted: false, fix: parsed.error.issues.map((e) => `${e.path.join('.')}: ${e.message}`) };
  if (!reason?.trim()) return { accepted: false, fix: ['Give a reason the reviewer can judge'] };
  const pl = await plan(db, type, parsed.data);
  if (pl.bad.length) return { accepted: false, fix: pl.bad };
  await db.batch([["INSERT INTO proposal (type, params, reason, evidence, status, created_at) VALUES (?, ?, ?, ?, 'pending', ?)", type, JSON.stringify(parsed.data), reason, JSON.stringify({ ...pl.evidence, before: pl.before, after: pl.after }), now()]]);
  const [{ id }] = await db.all('SELECT MAX(id) AS id FROM proposal');
  return { accepted: true, id, status: 'pending', next: 'A person approves or rejects it on the review page.', before: pl.before, after: pl.after };
}

export const listProposals = async (db) => (await db.all('SELECT * FROM proposal ORDER BY id DESC LIMIT 50')).map((r) => ({ ...r, params: JSON.parse(r.params), evidence: JSON.parse(r.evidence) }));
export const listChanges = (db) => db.all('SELECT * FROM change_log ORDER BY id DESC LIMIT 100');

// Called by the review page only. The checks run again, because the account may have changed since.
export async function decideProposal(db, { id, decision, who, note = '' }, effects = {}) {
  const [p] = await db.all('SELECT * FROM proposal WHERE id = ?', id);
  if (!p) throw new Error(`No proposal ${id}`);
  const stamp = (status, from) => ['UPDATE proposal SET status = ?, decided_by = ?, decided_at = ?, note = ? WHERE id = ? AND status = ?', status, who, now(), note, id, from];
  const log = (what, a, b) => ['INSERT INTO change_log (proposal_id, at, who, what, before, after) VALUES (?, ?, ?, ?, ?, ?)', id, now(), who, what, JSON.stringify(a), JSON.stringify(b)];
  if (decision === 'undo') {
    if (p.status !== 'applied') throw new Error('Only an applied change can be undone');
    const e = JSON.parse(p.evidence), params = JSON.parse(p.params);
    await db.batch([stamp('undone', 'applied'), ...undoOf(p.type, params), log(`undo ${p.type}`, e.after, e.before)]);
    return { id, status: 'undone' };
  }
  if (p.status !== 'pending') throw new Error(`Proposal ${id} is already ${p.status}`);
  if (decision !== 'approve') { await db.batch([stamp('rejected', 'pending')]); return { id, status: 'rejected' }; }
  const pl = await plan(db, p.type, JSON.parse(p.params));
  if (pl.bad.length) { await db.batch([['UPDATE proposal SET status = ?, note = ? WHERE id = ?', 'blocked', pl.bad.join(' '), id]]); return { id, status: 'blocked', why: pl.bad }; }
  const evidence = JSON.stringify({ ...pl.evidence, before: pl.before, after: pl.after });
  await db.batch([stamp('applied', 'pending'), ['UPDATE proposal SET evidence = ? WHERE id = ?', evidence, id], ...pl.apply, log(p.type, pl.before, pl.after)]);
  const outside = p.type === 'email_draft' && effects.emailDraft ? await effects.emailDraft(JSON.parse(p.params)) : undefined;
  return { id, status: 'applied', before: pl.before, after: pl.after, ...(outside && { hubspot: outside }) };
}
function undoOf(type, p) {
  // Reverse the amount, so a later change to the same campaign is kept.
  if (type === 'shift_budget') return [[p.from_campaign, p.dollars_per_day], [p.to_campaign, -p.dollars_per_day]].map(([k, d]) => ['UPDATE ad_budget SET daily_budget = daily_budget + ? WHERE campaign_key = ?', d, k]);
  if (type === 'pause_creative') return [["UPDATE ad_creative SET status = 'active' WHERE name = ?", p.creative]];
  if (type === 'upload_creative') return [['DELETE FROM ad_creative WHERE name = ?', p.name]];
  return [['DELETE FROM email_draft WHERE campaign_key = ? AND subject = ?', p.campaign, p.subject]];
}
export const adAccount = async (db) => ({ simulated: true, budgets: await db.all('SELECT b.campaign_key, label, daily_budget FROM ad_budget b JOIN campaign_map m USING (campaign_key)'), creatives: await db.all('SELECT * FROM ad_creative ORDER BY campaign_key, name') });
