const GROUPS = { channel: 'channel', campaign: 'channel, label', week: 'week' };
const SUMS = `ROUND(SUM(spend), 2) AS spend, SUM(engagements) AS engagements, SUM(platform_leads) AS platform_leads, SUM(crm_leads) AS crm_leads,
  SUM(sqls) AS sqls, SUM(pipeline) AS pipeline, ROUND(SUM(spend) / NULLIF(SUM(crm_leads), 0), 2) AS cost_per_lead, ROUND(SUM(spend) / NULLIF(SUM(sqls), 0), 2) AS cost_per_sql`;
const METRICS = ['spend', 'engagements', 'platform_leads', 'crm_leads', 'sqls', 'pipeline'];

export async function channelReport(db, { from, to, group_by = 'campaign' } = {}) {
  const [span] = await db.all('SELECT MIN(week) AS a, MAX(week) AS b FROM channel_performance');
  const range = [from ?? span.a, to ?? span.b];
  const g = GROUPS[group_by];
  if (!g) throw new Error(`group_by must be one of: ${Object.keys(GROUPS).join(', ')}`);
  const clean = (r) => { if (!r.spend) r.cost_per_lead = r.cost_per_sql = null; return r; };
  const rows = (await db.all(`SELECT ${g}, ${SUMS} FROM channel_performance WHERE week BETWEEN ? AND ? GROUP BY ${g} ORDER BY ${g}`, ...range)).map(clean);
  const [total] = await db.all(`SELECT ${SUMS} FROM channel_performance WHERE week BETWEEN ? AND ?`, ...range);
  return { weeks_starting: { from: range[0], to: range[1] }, group_by, rows, total, issues: await db.all('SELECT * FROM data_issue') };
}

// The raw export rows behind one figure.
export async function traceFigure(db, { label, metric, week }) {
  if (!METRICS.includes(metric)) throw new Error(`metric must be one of: ${METRICS.join(', ')}`);
  const rows = await db.all(`SELECT source, row_id, day, raw_name, ${metric} AS value FROM fact_mapped WHERE label = ? AND ${metric} <> 0 AND (? IS NULL OR week = ?) ORDER BY day, row_id`, label, week ?? null, week ?? null);
  return { label, metric, week: week ?? 'all weeks', total: Math.round(rows.reduce((s, r) => s + r.value, 0) * 100) / 100, row_count: rows.length, rows: rows.slice(0, 60) };
}

// Every number in a readout must be in the report. When a sentence names a campaign or
// channel, its numbers must come from that campaign or channel, or from the totals.
export async function checkReadout(db, { text, from, to }) {
  const CHANNELS = { paid: /\bpaid\b/, organic: /\borganic\b/, email: /\bemails?\b/, event: /\bevents?\b/ };
  const NAMES = { 'Search: non-brand': /non-?brand/, 'Search: brand': /(?<!non-)(?<!non)\bbrand(ed)?\b/, 'LinkedIn: researchers': /linkedin[^.]*researcher|researcher[^.]*linkedin/, 'LinkedIn: marketers': /linkedin[^.]*marketer|marketer[^.]*linkedin/ };
  const nameOf = (label) => NAMES[label] ?? new RegExp(label.toLowerCase().split(': ').pop().replace(/ campaign$/, ''));
  const figures = (rows) => rows.flatMap((r) => Object.values(r).filter((v) => typeof v === 'number'));
  const [campaigns, channels, weeks] = [await channelReport(db, { from, to }), await channelReport(db, { from, to, group_by: 'channel' }), await channelReport(db, { from, to, group_by: 'week' })];
  const always = figures([campaigns.total, ...campaigns.issues]);
  const all = [...always, ...figures([...campaigns.rows, ...channels.rows, ...weeks.rows])];
  const unsupported = [], MONTHS = /\b(January|February|March|April|May|June|July|August|September|October|November|December) \d{1,2}(, \d{4})?/g;
  for (const sentence of text.split(/(?<=[.!?])\s+|\n+/)) {
    const low = sentence.toLowerCase();
    const named = [...campaigns.rows.filter((r) => nameOf(r.label).test(low)), ...channels.rows.filter((r) => CHANNELS[r.channel]?.test(low))];
    const allowed = named.length ? [...always, ...figures(named)] : all;
    for (const m of sentence.replace(/\b\d{4}-\d{2}-\d{2}\b/g, ' ').replace(MONTHS, ' ').matchAll(/\$?(\d[\d,]*(?:\.\d+)?)(%|[kK]\b)?/g)) {
      const n = Number(m[1].replace(/,/g, ''));
      const fits = (v) => (m[2] ? Math.round(v / 1000) === Math.round(n) || Math.round(v / 100) / 10 === n : v === n || Math.round(v) === n);
      if (m[2] === '%' || !allowed.some(fits)) unsupported.push({ number: m[0], sentence: sentence.trim() });
    }
  }
  return { ok: unsupported.length === 0, unsupported, note: 'Percentages are always flagged, because the report does not calculate any. A correct number described as the wrong metric is not caught.' };
}
