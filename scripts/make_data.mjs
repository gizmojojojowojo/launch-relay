// Writes the sample channel exports for Panelwick, a fictional company.
// Seeded, so every run gives the same files. The mess is deliberate: each export
// uses its own date format, money format and campaign names, as real ones do.
import { writeFileSync } from 'node:fs';

let s = 20261102;
const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 4294967296);
const between = (a, b) => a + rnd() * (b - a);
const int = (a, b) => Math.round(between(a, b));
const pick = (a) => a[Math.floor(rnd() * a.length)];
const iso = (d) => d.toISOString().slice(0, 10);
const START = Date.UTC(2026, 10, 2); // Monday, November 2
const DAYS = 42;
const day = (i) => new Date(START + i * 86400000);
const weekend = (i) => [0, 6].includes(day(i).getUTCDay());
const csv = (name, head, rows) => {
  const q = (v) => (/[",\n]/.test(String(v)) ? `"${String(v).replace(/"/g, '""')}"` : v);
  writeFileSync(new URL(`../data/raw/${name}.csv`, import.meta.url), [head, ...rows].map((r) => r.map(q).join(',')).join('\n') + '\n');
  console.log(name, rows.length);
};

// Google Ads: cost in micros, ISO dates
const google = [];
for (let i = 0; i < DAYS; i++) {
  for (const [name, budget, cpc, ctr, cvr, from] of [
    ['PW | Async Launch | Search | Non-brand', 220, 7.6, 0.041, 0.052, 0],
    ['PW | Async Launch | Search | Brand', 40, 2.1, 0.16, 0.07, 0],
    ['PW_AsyncLaunch_Retarget_v2', 45, 3.4, 0.006, 0.02, 21], // added mid-flight by someone, never mapped
  ]) {
    if (i < from) continue;
    const cost = budget * between(0.86, 1.04) * (weekend(i) ? 0.55 : 1);
    const clicks = Math.max(1, Math.round(cost / (cpc * between(0.85, 1.15))));
    let conv = 0;
    for (let c = 0; c < clicks; c++) if (rnd() < cvr) conv++;
    google.push([`g${google.length + 1}`, iso(day(i)), name, Math.round(cost * 100) * 10000, Math.round(clicks / (ctr * between(0.85, 1.15))), clicks, conv]);
  }
}
csv('google_ads', ['row_id', 'day', 'campaign', 'cost_micros', 'impressions', 'clicks', 'conversions'], google);

// LinkedIn Ads: US dates, "$1,234.50", one row per creative, and one day exported twice
const linkedin = [];
const us = (d) => `${d.getUTCMonth() + 1}/${d.getUTCDate()}/${d.getUTCFullYear()}`;
for (let i = 0; i < DAYS; i++) {
  for (const [name, budget, cpc, lpc, creatives] of [
    ['async-launch_li_researchers', 260, 11.8, 0.075, [['res-quote', 0.4], ['res-demo-clip', 0.38], ['res-checklist', 0.22]]],
    ['async-launch_li_marketers', 300, 12.6, 0.11, [['mkt-speed-stat', 0.45], ['mkt-ebook', 0.4], ['mkt-demo-clip', 0.15]]],
  ]) {
    for (const [cr, share] of creatives) {
      const cost = budget * share * between(0.85, 1.05) * (weekend(i) ? 0.4 : 1);
      const clicks = Math.round(cost / (cpc * between(0.8, 1.2)));
      let leads = 0;
      const rate = cr === 'mkt-ebook' ? lpc * 1.7 : lpc;
      for (let c = 0; c < clicks; c++) if (rnd() < rate) leads++;
      const money = `$${cost.toFixed(2).replace(/\B(?=(\d{3})+(?!\d))/g, ',')}`;
      const row = [us(day(i)), name, cr, money, Math.round(cost * between(17, 24)), clicks, leads];
      linkedin.push([`l${linkedin.length + 1}`, ...row]);
      if (i === 16) linkedin.push([`l${linkedin.length + 1}`, ...row]);
    }
  }
}
csv('linkedin_ads', ['row_id', 'start_date', 'campaign_name', 'creative', 'total_spent', 'impressions', 'clicks', 'leads'], linkedin);

// Web analytics: dates as YYYYMMDD
const organic = [];
for (let i = 0; i < DAYS; i++)
  for (const [page, base] of [['/async', 46], ['/blog/async-vs-live-interviews', 70], ['/templates/interview-guide', 38]])
    organic.push([`o${organic.length + 1}`, iso(day(i)).replace(/-/g, ''), page, Math.round(base * (1 + i / 70) * between(0.75, 1.2) * (weekend(i) ? 0.45 : 1))]);
csv('web_organic', ['row_id', 'date', 'landing_page', 'sessions'], organic);

// Email: one row per send
const email = [
  ['Async Launch: customers', '2026-11-03T15:00:00Z', 4120, 4066, 1911, 208],
  ['Async Launch: open prospects', '2026-11-04T16:00:00Z', 6890, 6702, 2480, 241],
  ['Async nurture 1', '2026-11-12T16:00:00Z', 1310, 1290, 561, 74],
  ['Async nurture 2', '2026-11-19T16:00:00Z', 1288, 1271, 520, 58],
  ['Async nurture 3', '2026-12-01T16:00:00Z', 1262, 1249, 489, 63],
  ['Webinar invite', '2026-11-10T16:00:00Z', 6702, 6588, 2437, 312],
].map((r, i) => [`e${i + 1}`, ...r]);
csv('hubspot_email', ['row_id', 'email_name', 'send_time', 'sent', 'delivered', 'opens', 'clicks'], email);

// Events: one row per registrant, with repeat sign-ups in different letter case
const first = ['Ana', 'Ben', 'Cleo', 'Dev', 'Esi', 'Femi', 'Gwen', 'Hugo', 'Iris', 'Jae', 'Kofi', 'Lena', 'Mara', 'Nico', 'Omar', 'Priya', 'Quinn', 'Rosa', 'Sam', 'Tess', 'Uma', 'Vik', 'Wren', 'Yara', 'Zane'];
const comp = ['northgrove', 'bellacre', 'tidewater-labs', 'openfern', 'marlowe-health', 'quartzline', 'juniperbank', 'halcyon-edu', 'brightsill', 'copperkite', 'fenwick-foods', 'lumenpost'];
const events = [];
for (const [ev, date, n, rate] of [['Webinar: Async interviews in practice', '2026-11-19', 214, 0.44], ['Research leaders roundtable', '2026-12-08', 24, 0.75]]) {
  for (let i = 0; i < n; i++) {
    const mail = `${pick(first).toLowerCase()}.${i}@${pick(comp)}.example`;
    const st = rnd() < rate ? 'Attended' : 'No show';
    events.push([`v${events.length + 1}`, ev, date, mail, st]);
    if (i % 19 === 5) events.push([`v${events.length + 1}`, ev, date, mail.toUpperCase(), st]);
  }
}
csv('event_attendees', ['row_id', 'event_name', 'event_date', 'email', 'status'], events);
csv('event_costs', ['row_id', 'event_name', 'cost'], [['c1', 'Webinar: Async interviews in practice', 3500], ['c2', 'Research leaders roundtable', 4200]]);

// CRM leads: UTM campaign values as people actually typed them
const leads = [];
for (const [utms, n, sql, opp, lo, hi, from, to] of [
  [['async_search_nb', 'Async_Search_NB', 'async-search-nb'], 52, 0.31, 0.5, 8, 34, 0, 41],
  [['async_search_brand', 'async-search-brand'], 26, 0.42, 0.55, 8, 40, 0, 41],
  [['async_li_researchers', 'async-launch_li_researchers', 'Async LI Researchers'], 41, 0.34, 0.5, 10, 42, 0, 41],
  [['async_li_marketers', 'async-launch_li_marketers', 'asynclimarketers'], 47, 0.07, 0.3, 5, 14, 0, 41],
  [['async_email_launch', 'Async Email Launch'], 34, 0.24, 0.5, 8, 30, 1, 20],
  [['async_nurture', 'async-nurture'], 19, 0.26, 0.5, 8, 24, 10, 41],
  [['async_webinar', 'webinar-async', 'Async_Webinar'], 58, 0.33, 0.55, 8, 38, 8, 30],
  [['async_roundtable'], 13, 0.54, 0.7, 18, 60, 36, 41],
  [['async_organic'], 55, 0.18, 0.45, 6, 28, 0, 41],
  [['asynclaunch_retarget'], 7, 0.15, 0.4, 6, 14, 22, 41],
  [[''], 24, 0.17, 0.4, 6, 24, 0, 41],
]) for (let i = 0; i < n; i++) {
    const d = day(int(from, to));
    const isSql = rnd() < sql, isOpp = isSql && rnd() < opp;
    leads.push([d, `${pick(first).toLowerCase()}.${leads.length}@${pick(comp)}.example`, pick(utms), isOpp ? 'opportunity' : isSql ? 'sql' : 'lead', isOpp ? Math.round(between(lo, hi)) * 1000 : '']);
  }
leads.push([day(3), 'test@panelwick.example', 'async_search_nb', 'lead', ''], [day(17), 'qa+form@panelwick.example', 'async_webinar', 'sql', '']);
leads.sort((a, b) => a[0] - b[0]);
csv('crm_leads', ['row_id', 'created', 'email', 'utm_campaign', 'stage', 'amount'], leads.map(([d, ...r], i) => [`r${i + 1}`, iso(d), ...r]));
