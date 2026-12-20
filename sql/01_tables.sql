-- Raw exports land here untouched. Every row keeps its row_id so a figure can be traced back.
CREATE TABLE raw_google_ads (row_id TEXT PRIMARY KEY, day TEXT, campaign TEXT, cost_micros INTEGER, impressions INTEGER, clicks INTEGER, conversions INTEGER);
CREATE TABLE raw_linkedin_ads (row_id TEXT PRIMARY KEY, start_date TEXT, campaign_name TEXT, creative TEXT, total_spent TEXT, impressions INTEGER, clicks INTEGER, leads INTEGER);
CREATE TABLE raw_web_organic (row_id TEXT PRIMARY KEY, date TEXT, landing_page TEXT, sessions INTEGER);
CREATE TABLE raw_hubspot_email (row_id TEXT PRIMARY KEY, email_name TEXT, send_time TEXT, sent INTEGER, delivered INTEGER, opens INTEGER, clicks INTEGER);
CREATE TABLE raw_event_attendees (row_id TEXT PRIMARY KEY, event_name TEXT, event_date TEXT, email TEXT, status TEXT);
CREATE TABLE raw_event_costs (row_id TEXT PRIMARY KEY, event_name TEXT, cost REAL);
CREATE TABLE raw_crm_leads (row_id TEXT PRIMARY KEY, created TEXT, email TEXT, utm_campaign TEXT, stage TEXT, amount REAL);
CREATE TABLE campaign_map (campaign_key TEXT PRIMARY KEY, label TEXT, channel TEXT, owner TEXT);
CREATE TABLE campaign_alias (raw_name TEXT PRIMARY KEY, campaign_key TEXT);

-- Work the agent and the marketers do together.
CREATE TABLE handoff (launch TEXT, stage TEXT, content TEXT, status TEXT, note TEXT, updated_at TEXT, PRIMARY KEY (launch, stage));
CREATE TABLE inbox_lead (id TEXT PRIMARY KEY, name TEXT, email TEXT, title TEXT, company TEXT, employees INTEGER, message TEXT, signals TEXT, fit INTEGER, intent INTEGER, route TEXT, reasons TEXT);
CREATE TABLE ad_budget (campaign_key TEXT PRIMARY KEY, daily_budget REAL);
CREATE TABLE ad_creative (name TEXT PRIMARY KEY, campaign_key TEXT, headline TEXT, body TEXT, status TEXT);
CREATE TABLE email_draft (id INTEGER PRIMARY KEY AUTOINCREMENT, campaign_key TEXT, subject TEXT, preview TEXT, body TEXT, audience TEXT, hubspot_id TEXT);
CREATE TABLE proposal (id INTEGER PRIMARY KEY AUTOINCREMENT, type TEXT, params TEXT, reason TEXT, evidence TEXT, status TEXT, created_at TEXT, decided_by TEXT, decided_at TEXT, note TEXT);
CREATE TABLE change_log (id INTEGER PRIMARY KEY AUTOINCREMENT, proposal_id INTEGER, at TEXT, who TEXT, what TEXT, before TEXT, after TEXT);
