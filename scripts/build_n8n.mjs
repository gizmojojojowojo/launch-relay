// Writes the two n8n workflow files. Edit them in n8n after import; this script only keeps the files easy to review.
import { writeFileSync } from 'node:fs';
const node = (name, type, typeVersion, x, y, parameters, extra = {}) => ({ id: name.toLowerCase().replace(/\W+/g, '-'), name, type: `n8n-nodes-base.${type}`, typeVersion, position: [x, y], parameters, ...extra });
const header = (id, name) => ({ credentials: { httpHeaderAuth: { id, name } } });
const team = header('relayTeam', 'Launch Relay team token'), claude = header('relayClaude', 'Anthropic API key');
const http = (name, x, y, method, url, body, cred, headers) => node(name, 'httpRequest', 4.2, x, y, {
  method, url, authentication: 'genericCredentialType', genericAuthType: 'httpHeaderAuth',
  ...(headers && { sendHeaders: true, headerParameters: { parameters: headers } }),
  ...(body && { sendBody: true, specifyBody: 'json', jsonBody: body }), options: {},
}, { ...cred, retryOnFail: true, maxTries: 3, waitBetweenTries: 2000 });
const settings = (x, y, extra = []) => node('Settings', 'set', 3.4, x, y, { mode: 'manual', assignments: { assignments: [['relay_url', 'http://localhost:8787'], ['claude_url', 'https://api.anthropic.com'], ['model', 'claude-haiku-5-5'], ...extra].map(([name, value]) => ({ id: name, name, value, type: 'string' })) }, includeOtherFields: true, options: {} });
const note = (content, x, y, w = 380, h = 190) => node(`Note ${x} ${y}`, 'stickyNote', 1, x, y, { content, width: w, height: h });
const iff = (name, x, y, left) => node(name, 'if', 2.2, x, y, { conditions: { options: { caseSensitive: true, leftValue: '', typeValidation: 'strict', version: 2 }, combinator: 'and', conditions: [{ id: 'c1', leftValue: left, rightValue: '', operator: { type: 'boolean', operation: 'true', singleValue: true } }] }, options: {} });
const V = [{ name: 'anthropic-version', value: '2023-06-01' }];
const link = (pairs) => pairs.reduce((c, [a, b, out = 0]) => { (c[a] ??= { main: [] }).main[out] ??= []; c[a].main[out].push({ node: b, type: 'main', index: 0 }); return c; }, {});
const save = (file, id, name, nodes, connections) => writeFileSync(new URL(`../n8n/${file}.json`, import.meta.url), JSON.stringify({ id, name, nodes, connections, active: false, settings: { executionOrder: 'v1' } }, null, 1));

save('lead-intake', 'relayLeadIntake1', 'Launch Relay: lead intake', [
  note('## Lead intake\nA form posts here. Claude reads the message and quotes its evidence. The points come from config/scoring.json, not from the model.', -40, -240),
  node('Form submitted', 'webhook', 2, 0, 0, { httpMethod: 'POST', path: 'relay-lead', responseMode: 'responseNode', options: {} }, { webhookId: 'relay-lead' }),
  settings(220, 0),
  http('Save lead', 440, 0, 'POST', '={{ $json.relay_url }}/api/leads', '={{ JSON.stringify($json.body) }}', team),
  http('Claude reads it', 660, 0, 'POST', "={{ $('Settings').item.json.claude_url }}/v1/messages", `={{ JSON.stringify({ model: $('Settings').item.json.model, max_tokens: 500, system: $json.rubric, tools: [$json.tool], tool_choice: { type: 'tool', name: 'record' }, messages: [{ role: 'user', content: 'Job title: ' + ($('Settings').item.json.body.title || 'not given') + '\\nMessage:\\n' + $('Settings').item.json.body.message }] }) }}`, claude, V),
  http('Score and save', 880, 0, 'POST', "={{ $('Settings').item.json.relay_url }}/api/leads/{{ $('Save lead').item.json.id }}/signals", "={{ JSON.stringify($json.content.find(c => c.type === 'tool_use').input) }}", team),
  iff('Sales now?', 1100, 0, "={{ $json.route === 'sales_now' }}"),
  node('Alert for sales', 'set', 3.4, 1320, -100, { mode: 'manual', assignments: { assignments: [{ id: 'alert', name: 'alert', type: 'string', value: "={{ $json.name }} at {{ $json.company }} scored {{ $json.total }}.\n{{ $json.reasons.join('\\n') }}" }] }, includeOtherFields: true, options: {} }),
  note('Put a Slack or email node after "Alert for sales". It is left out so importing this file can never message anyone.', 1300, -320, 320, 150),
  node('Reply to form', 'respondToWebhook', 1.1, 1540, 0, { respondWith: 'json', responseBody: "={{ JSON.stringify({ id: $json.id, route: $json.route, total: $json.total, alert: $json.alert }) }}", options: {} }),
], link([['Form submitted', 'Settings'], ['Settings', 'Save lead'], ['Save lead', 'Claude reads it'], ['Claude reads it', 'Score and save'], ['Score and save', 'Sales now?'], ['Sales now?', 'Alert for sales', 0], ['Sales now?', 'Reply to form', 1], ['Alert for sales', 'Reply to form']]));

const prompt = 'Write a weekly readout for a marketing lead, under 160 words. Say what is working, what is not, and one decision to make. Judge campaigns on sales-qualified leads, not on what ad platforms claim. Mention data problems that affect the numbers. Use only figures in the report, with no percentages and no math of your own.';
save('weekly-readout', 'relayWeeklyRead1', 'Launch Relay: weekly readout', [
  note('## Weekly readout\nEvery Monday at 8. A draft whose numbers are not in the report goes to a person instead of the channel.', -40, -240),
  node('Monday 8am', 'scheduleTrigger', 1.2, 0, 0, { rule: { interval: [{ field: 'weeks', triggerAtDay: [1], triggerAtHour: 8 }] } }),
  node('Run by hand', 'manualTrigger', 1, 0, 180, {}),
  settings(220, 0),
  http('Get report', 440, 0, 'GET', '={{ $json.relay_url }}/api/report?group_by=campaign', null, team),
  http('Claude drafts it', 660, 0, 'POST', "={{ $('Settings').item.json.claude_url }}/v1/messages", `={{ JSON.stringify({ model: $('Settings').item.json.model, max_tokens: 700, system: ${JSON.stringify(prompt)}, messages: [{ role: 'user', content: JSON.stringify($json) }] }) }}`, claude, V),
  http('Check the numbers', 880, 0, 'POST', "={{ $('Settings').item.json.relay_url }}/api/readout/check", "={{ JSON.stringify({ text: $json.content.filter(c => c.type === 'text').map(c => c.text).join('\\n') }) }}", team),
  iff('All in the report?', 1100, 0, '={{ $json.ok }}'),
  ...[['Ready to post', -100, 'ready'], ['Needs a person', 100, 'needs review']].map(([n, y, status]) => node(n, 'set', 3.4, 1320, y, { mode: 'manual', assignments: { assignments: [{ id: 's', name: 'status', type: 'string', value: status }, { id: 'r', name: 'readout', type: 'string', value: "={{ $('Claude drafts it').item.json.content.filter(c => c.type === 'text').map(c => c.text).join('\\n') }}" }, { id: 'u', name: 'numbers_to_check', type: 'string', value: "={{ $json.unsupported.map(u => u.number).join(', ') }}" }] }, options: {} })),
  note('Add your Slack or email node after each branch.', 1300, 260, 320, 100),
], link([['Monday 8am', 'Settings'], ['Run by hand', 'Settings'], ['Settings', 'Get report'], ['Get report', 'Claude drafts it'], ['Claude drafts it', 'Check the numbers'], ['Check the numbers', 'All in the report?'], ['All in the report?', 'Ready to post', 0], ['All in the report?', 'Needs a person', 1]]));
