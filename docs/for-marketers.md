# Guide for marketers

You work in Claude as usual. Launch Relay gives Claude your campaign data and a way to draft changes. It cannot spend money, publish an ad or send an email without a person's approval.

## Things to ask

- "Write this week's readout."
- "Where does the 118 for LinkedIn marketers come from?"
- "Go through the new leads and tell me who to call today."
- "Find one paid change worth making."
- "Draft the creative brief from the approved positioning. The webinar is our main bet."
- "Draft a nurture email for people who came to the webinar."

## Approving

1. Open the review page and sign in with your name and the review key.
2. Read the reason and the evidence under each item.
3. Approve it, reject it or ask for changes. Claude sees your note the next time it checks.
4. Use **Undo** under Applied changes to reverse something.

An approved email becomes a draft. You send it yourself from HubSpot.

## When Claude says no

| Message | What to do |
|---|---|
| More than 20% of the current budget | Move a smaller amount, then review in a week |
| Wait for 14 days and $1500 | There is too little data to judge the campaign yet |
| Not approved yet | Ask the owner named in the message |
| A number is flagged in a readout | Ask Claude to trace it. If it cannot, take the number out. |

## Changing the rules yourself

- What a lead is worth: `config/scoring.json`
- Limits on changes and blocked phrases: `config/guardrails.json`
- A campaign name the report does not recognize: add a line to `data/campaign_alias.csv`, then ask whoever runs Launch Relay to reload the data

Ask for a second pair of eyes on any of these, because they affect everyone.
