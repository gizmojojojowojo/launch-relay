import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js';
import { buildServer } from './mcp.mjs';
import { channelReport, checkReadout } from './report.mjs';
import { addLead, recordSignals } from './leads.mjs';
import { decideStage } from './launch.mjs';
import { decideProposal } from './proposals.mjs';
import { saveScore, emailDraft } from './hubspot.mjs';
import { loginPage, reviewPage } from './review.mjs';

const json = (o, status = 200) => Response.json(o, { status });
const html = (b, status = 200) => new Response(b, { status, headers: { 'content-type': 'text/html; charset=utf-8', 'content-security-policy': "default-src 'none'; style-src 'unsafe-inline'; form-action 'self'; frame-ancestors 'none'", 'cache-control': 'no-store' } });
const digest = async (s) => [...new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s)))].map((b) => b.toString(16).padStart(2, '0')).join('');
const same = async (a, b) => Boolean(a && b) && (await digest(a)) === (await digest(b));
// The cookie is a signature over the name, so neither half can be changed.
const sign = async (env, who) => `${encodeURIComponent(who)}.${await digest(`${env.REVIEW_KEY}|${who}`)}`;
async function reviewer(env, req) {
  const raw = /(?:^|;\s*)relay=([^;]+)/.exec(req.headers.get('cookie') ?? '')?.[1];
  if (!raw) return null;
  const who = decodeURIComponent(raw.slice(0, raw.lastIndexOf('.')));
  return (await same(raw, await sign(env, who))) ? who : null;
}

export async function handle(req, db, env) {
  const url = new URL(req.url), path = url.pathname, post = req.method === 'POST';
  if (path === '/') return Response.redirect(`${url.origin}/review`, 302);
  if (path.startsWith('/review')) {
    if (!env.REVIEW_KEY) return json({ error: 'REVIEW_KEY is not set' }, 503);
    if (path === '/review/login' && post) {
      const f = await req.formData();
      if (!(await same(String(f.get('key')), env.REVIEW_KEY))) return html(loginPage('That key did not match. Try again.'), 401);
      return new Response(null, { status: 303, headers: { location: '/review', 'set-cookie': `relay=${await sign(env, String(f.get('who')).slice(0, 60))}; HttpOnly; SameSite=Strict; Path=/review; Max-Age=28800${url.protocol === 'https:' ? '; Secure' : ''}` } });
    }
    const who = await reviewer(env, req);
    if (!who) return html(loginPage(), path === '/review' ? 200 : 401);
    if (path === '/review/decide' && post) {
      const f = Object.fromEntries(await req.formData());
      try { f.kind === 'stage' ? await decideStage(db, { stage: f.id, decision: f.decision, who, note: f.note }) : await decideProposal(db, { id: Number(f.id), decision: f.decision, who, note: f.note }, { emailDraft: emailDraft(env) }); } catch (e) { return html(loginPage(e.message), 409); }
      return new Response(null, { status: 303, headers: { location: '/review' } });
    }
    return html(await reviewPage(db, who));
  }
  if (!(await same(req.headers.get('authorization')?.replace(/^Bearer /, ''), env.TEAM_TOKEN))) return json({ error: 'Unauthorized' }, 401);
  if (path === '/mcp') {
    const transport = new WebStandardStreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    await buildServer(db, env).connect(transport);
    return transport.handleRequest(req);
  }
  try {
    if (path === '/api/report') return json(await channelReport(db, Object.fromEntries(url.searchParams)));
    if (path === '/api/readout/check' && post) return json(await checkReadout(db, await req.json()));
    if (path === '/api/leads' && post) { const l = await req.json(); return l.email && l.message ? json(await addLead(db, l)) : json({ error: 'email and message are required' }, 400); }
    const m = /^\/api\/leads\/(\w+)\/signals$/.exec(path);
    if (m && post) { const r = await recordSignals(db, m[1], await req.json()); return json({ ...r, hubspot: await saveScore(env, r).catch((e) => e.message) }); }
  } catch (e) { return json({ error: e.message }, 400); }
  return json({ error: 'Not found' }, 404);
}
