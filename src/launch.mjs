import { z } from 'zod';
import guard from '../config/guardrails.json' with { type: 'json' };
const now = () => new Date().toISOString();
const id = z.string().min(1).max(40);

// Each stage points at ids in the stage before it, so a claim can be followed from the ad back to the brief.
export const STAGES = {
  brief: { owner: 'Product Marketing', schema: null },
  positioning: { owner: 'Product Marketing', schema: z.object({
    one_liner: z.string().max(140),
    messages: z.array(z.object({ id, audience: z.string(), message: z.string(), proof_ids: z.array(id).min(1) })).min(2).max(6),
  }) },
  creative_brief: { owner: 'Design and Content', schema: z.object({
    tone: z.string(),
    assets: z.array(z.object({ id, type: z.enum(['ad', 'landing_page', 'email', 'event', 'blog_post', 'video']), message_id: id, audience: z.string(), what_it_must_do: z.string(), format: z.string(), avoid: z.string() })).min(2).max(12),
  }) },
  channel_plan: { owner: 'Demand Generation', schema: z.object({
    lines: z.array(z.object({ channel: z.enum(['paid', 'organic', 'email', 'event']), campaign: z.string(), asset_ids: z.array(id).min(1), budget_per_day: z.number().min(0), success_measure: z.string() })).min(2).max(12),
  }) },
};
const ORDER = Object.keys(STAGES);
const read = async (db, launch, stage) => { const [r] = await db.all('SELECT * FROM handoff WHERE launch = ? AND stage = ?', launch, stage); return r && { ...r, content: JSON.parse(r.content) }; };

function problems(stage, c, prev, brief) {
  const bad = [], text = JSON.stringify(c).toLowerCase();
  const need = (list, ok, what) => list.forEach((x) => { if (!ok.has(x)) bad.push(`${what} "${x}" does not exist in the approved stage before this one`); });
  const ids = (a) => new Set(a.map((x) => x.id));
  if (stage === 'positioning') need(c.messages.flatMap((m) => m.proof_ids), ids(brief.proof), 'Proof');
  if (stage === 'creative_brief') need(c.assets.map((a) => a.message_id), ids(prev.messages), 'Message');
  if (stage === 'channel_plan') {
    need(c.lines.flatMap((l) => l.asset_ids), ids(prev.assets), 'Asset');
    const sum = c.lines.filter((l) => l.channel === 'paid').reduce((s, l) => s + l.budget_per_day, 0);
    if (sum > brief.paid_budget_per_day) bad.push(`Paid lines add up to $${sum} a day. The brief allows $${brief.paid_budget_per_day}.`);
  }
  for (const p of guard.blocked_phrases) if (text.includes(p)) bad.push(`Blocked phrase: "${p}"`);
  return bad;
}

export async function getLaunch(db, launch = 'async') {
  const done = await db.all('SELECT stage, status, note, updated_at, content FROM handoff WHERE launch = ?', launch);
  const by = Object.fromEntries(done.map((r) => [r.stage, { ...r, content: JSON.parse(r.content) }]));
  const next = ORDER.find((s) => by[s]?.status !== 'approved');
  return { launch, stages: ORDER.map((s) => by[s] ?? { stage: s, status: 'not started' }).map((s) => ({ ...s, owner: STAGES[s.stage].owner })), next_stage: next ?? 'all approved' };
}

export async function saveStage(db, { launch = 'async', stage, content }) {
  const i = ORDER.indexOf(stage);
  if (i < 1) throw new Error(`stage must be one of: ${ORDER.slice(1).join(', ')}`);
  const prev = await read(db, launch, ORDER[i - 1]);
  if (prev?.status !== 'approved') throw new Error(`${ORDER[i - 1]} is not approved yet. ${STAGES[ORDER[i - 1]].owner} has to approve it on the review page first.`);
  if ((await read(db, launch, stage))?.status === 'approved') throw new Error(`${stage} is already approved. Ask its owner to reopen it on the review page.`);
  const parsed = STAGES[stage].schema.safeParse(content);
  if (!parsed.success) return { saved: false, fix: parsed.error.issues.map((e) => `${e.path.join('.')}: ${e.message}`) };
  const fix = problems(stage, parsed.data, prev.content, (await read(db, launch, 'brief')).content);
  if (fix.length) return { saved: false, fix };
  await db.batch([['INSERT INTO handoff (launch, stage, content, status, note, updated_at) VALUES (?, ?, ?, ?, NULL, ?) ON CONFLICT (launch, stage) DO UPDATE SET content = excluded.content, status = excluded.status, note = NULL, updated_at = excluded.updated_at', launch, stage, JSON.stringify(parsed.data), 'waiting for approval', now()]]);
  return { saved: true, status: 'waiting for approval', approver: STAGES[stage].owner };
}

// Called by the review page only. Reopening a stage also reopens everything built on it.
export async function decideStage(db, { launch = 'async', stage, decision, who, note }) {
  const row = await read(db, launch, stage);
  if (!row) throw new Error('Nothing to decide');
  const status = decision === 'approve' ? 'approved' : 'changes requested';
  const list = [['UPDATE handoff SET status = ?, note = ?, updated_at = ? WHERE launch = ? AND stage = ?', status, `${who}: ${note || status}`, now(), launch, stage]];
  if (status !== 'approved') for (const s of ORDER.slice(ORDER.indexOf(stage) + 1)) list.push(['UPDATE handoff SET status = ?, note = ? WHERE launch = ? AND stage = ?', 'needs rework', `${stage} was reopened`, launch, s]);
  await db.batch(list);
  return { stage, status };
}
