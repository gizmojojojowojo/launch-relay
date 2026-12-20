// Puts data/sample_run.json into the demo page.
import { readFileSync, writeFileSync } from 'node:fs';
const at = (p) => new URL(`../${p}`, import.meta.url), d = JSON.parse(readFileSync(at('data/sample_run.json')));
for (const t of Object.values(d.traces)) { delete t.platform_leads; t.sqls.rows = t.sqls.rows.map(({ row_id, day, raw_name }) => ({ row_id, day, raw_name })); }
const keep = { brief: d.brief, stages: d.stages, leads: d.leads, report: d.report, traces: d.traces, readout: d.readout };
writeFileSync(at('site/index.html'), readFileSync(at('site/template.html'), 'utf8').replace('/*DATA*/', () => JSON.stringify(keep).replace(/</g, '\\u003c')));
