// Optional. Without HUBSPOT_TOKEN nothing leaves this system.
async function call(env, path, body) {
  const res = await fetch((env.HUBSPOT_URL ?? 'https://api.hubapi.com') + path, { method: 'POST', headers: { authorization: `Bearer ${env.HUBSPOT_TOKEN}`, 'content-type': 'application/json' }, body: JSON.stringify(body) });
  if (!res.ok) throw new Error(`HubSpot ${res.status}: ${(await res.text()).slice(0, 200)}`);
  return res.json();
}
// Needs four custom contact properties: relay_fit, relay_intent, relay_route, relay_reasons.
export const contactBody = (r) => ({ inputs: [{ idProperty: 'email', id: r.email, properties: { email: r.email, firstname: r.name?.split(' ')[0] ?? '', lastname: r.name?.split(' ').slice(1).join(' ') ?? '', company: r.company ?? '', relay_fit: r.fit, relay_intent: r.intent, relay_route: r.route, relay_reasons: r.reasons.join('\n') } }] });
export const saveScore = async (env, r) => (!env.HUBSPOT_TOKEN || ['not_a_lead', 'support'].includes(r.route) ? 'skipped' : (await call(env, '/crm/v3/objects/contacts/batch/upsert', contactBody(r)), 'saved'));
// Creates a draft only. There is no send call anywhere in this repository.
export const emailDraft = (env) => async (p) => {
  if (!env.HUBSPOT_TOKEN) return 'skipped, no HubSpot token';
  try { return `draft ${(await call(env, '/marketing/v3/emails', { name: `${p.campaign}: ${p.subject}`, subject: p.subject })).id} created, paste the body in HubSpot`; } catch (e) { return `draft saved here but not in HubSpot. ${e.message}`; }
};
