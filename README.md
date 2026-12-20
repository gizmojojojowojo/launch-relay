# Launch Relay

Launch Relay lets marketers run campaign work from Claude: plan a launch, read cross-channel results, score new leads and propose paid or email changes. A person approves every change on a separate page.

It runs on sample data for Panelwick, a fictional company that makes interview software. The ad account is simulated. All people, companies and results in the data are invented.

## Try it

You need Node 22.13 or later.

```bash
npm install
npm start
```

Open http://localhost:8787/review with the review key printed in the terminal. In a second terminal, connect Claude Code:

```bash
claude mcp add launch-relay -- node --no-warnings "$PWD/src/stdio.mjs"
```

Then ask Claude for the weekly readout, or use one of the four built-in prompts. [docs/for-marketers.md](docs/for-marketers.md) is the guide for people who never open this repository.

## What it does

| Job | How it works |
|---|---|
| Launch handoffs | Brief, positioning, creative brief, channel plan. Each stage cites items in the one before it and waits for its owner to approve. |
| Cross-channel report | Seven exports become one table in SQL. Any figure can be traced to its raw rows. |
| Lead scoring | Claude records what a message says, with quotes. A settings file turns that into points and a route. |
| Paid and email changes | The agent proposes. Limits are checked when it proposes and again when a person approves. Every applied change is logged and can be undone here. |
| Scheduled work | Two n8n workflows: lead intake, and a Monday readout whose numbers are checked before it is posted. |

## Decisions worth knowing

**The agent has no approve tool.** Approval needs a key the agent never receives, on a page the agent's token cannot open. The local setup is for trying it out: Claude Code can edit files on your computer, including this database. Use the hosted version when approval has to hold.

**The model reads and fixed rules score.** A marketer can change what a title or a timeline is worth in `config/scoring.json` and see the effect after a restart. Scores can be explained line by line.

**Unmatched data stays visible.** A campaign with an unknown name is kept in the totals as "Unmapped campaign" and listed as a problem. Leads with no UTM are never assigned to a channel.

**Platform leads and CRM leads sit side by side.** Ad platforms count generously, and budget decisions here use sales-qualified leads.

**The readout check compares numbers by campaign.** In testing, a wrong figure first passed because the same number appeared elsewhere in the report. The check now looks at the campaign named in the sentence. It does not catch a correct number described as the wrong metric.

## Test results

| Check | Result |
|---|---|
| Automated tests (`npm test`) | 12 of 12 pass |
| Scoring rules against the answer key (`node --no-warnings evals/rules.mjs`) | 29 of 30 routes match |
| n8n workflows | Both ran in n8n 2.35.7 against the local server, with fixed replies in place of the Claude API |
| Cloudflare Worker | Ran locally on D1. Its report matched plain SQLite exactly. |

The rules check uses the answer key's own readings, so it measures the rules and not the model. One rule was added after the first run scored 28: a lead who says "later" goes to nurture. The remaining miss is a researcher asking about Q1, labeled nurture in the key and sent to sales by the rules.

**Not done yet:** the model evaluation (`npm run eval`, needs an Anthropic API key), a live run into HubSpot, and a hosted deployment. The HubSpot calls pass a test against a stand-in server.

## Files

- `data/raw` sample exports, `sql` the models that unify them
- `config` scoring points and change limits
- `src` the MCP server, review page and API
- `n8n` the two workflows to import
- `evals` 30 labeled leads and the scripts that score them
- `docs` [process map](docs/process-map.md), [marketer guide](docs/for-marketers.md), [pilot scorecard](docs/pilot-scorecard.md), [setup](docs/setup.md)

Built by [Joe Unhammer](https://junhammer.com) with Claude.
