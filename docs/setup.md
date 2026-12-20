# Setup

## Cloudflare

```bash
npx wrangler d1 create launch-relay     # put the ID it prints in wrangler.toml
for f in 01_tables 02_unified 03_seed; do npx wrangler d1 execute launch-relay --remote --file sql/$f.sql; done
npx wrangler secret put TEAM_TOKEN
npx wrangler secret put REVIEW_KEY
npx wrangler deploy
claude mcp add --transport http launch-relay https://YOUR-WORKER/mcp --header "Authorization: Bearer YOUR-TEAM-TOKEN"
```

Use long random values for both secrets, and give the review key only to people who approve changes. Everyone who reviews shares one key and types their own name, so for real use put the review page behind your company sign-in.

## Reloading the data

After changing a file in `data`, run `npm run seed`, delete `relay.db` and restart. This also clears proposals, approvals and scored leads, because the sample setup keeps everything in one file.

## n8n

1. Import both files from the `n8n` folder.
2. Create two Header Auth credentials. Name one **Launch Relay team token**, with header `Authorization` and value `Bearer YOUR-TEAM-TOKEN`. Name the other **Anthropic API key**, with header `x-api-key`.
3. Select them in the HTTP nodes, and set your address in the Settings node.
4. Add your own Slack or email node where the notes say so.
5. Protect the lead form's webhook before publishing it. It is open by default.

## HubSpot

Set `HUBSPOT_TOKEN` as a secret. It needs permission to write contacts and marketing emails. Create four contact properties first: `relay_fit` (number), `relay_intent` (number), `relay_route` (single-line text) and `relay_reasons` (multi-line text). Without the token, nothing is sent to HubSpot.

Email approval creates a draft with a name and subject. The body is kept in Launch Relay for you to paste in.
