-- One table for every channel: week x campaign.
-- Written for SQLite, which is what Cloudflare D1 runs.

-- Names are compared without case, spaces or punctuation, so "Async_Search_NB"
-- and "async-search-nb" are the same campaign.
CREATE VIEW name_lookup AS
SELECT lower(replace(replace(replace(replace(raw_name, ' ', ''), '_', ''), '-', ''), '|', '')) AS norm, campaign_key FROM campaign_alias
UNION
SELECT lower(replace(campaign_key, '_', '')), campaign_key FROM campaign_map;

-- LinkedIn: parse M/D/YYYY and "$1,234.50", and keep one copy of rows exported twice.
CREATE VIEW stg_linkedin AS
WITH p AS (
  SELECT *, instr(start_date, '/') AS s1, instr(substr(start_date, instr(start_date, '/') + 1), '/') AS s2 FROM raw_linkedin_ads
)
SELECT MIN(row_id) AS row_id,
  substr(start_date, -4) || '-' || substr('0' || substr(start_date, 1, s1 - 1), -2) || '-' || substr('0' || substr(start_date, s1 + 1, s2 - 1), -2) AS day,
  campaign_name AS raw_name, creative,
  CAST(replace(replace(total_spent, '$', ''), ',', '') AS REAL) AS spend, impressions, clicks, leads
FROM p GROUP BY start_date, campaign_name, creative, total_spent, impressions, clicks, leads;

-- Events: one row per person, however many times they registered.
CREATE VIEW stg_event AS
SELECT MIN(row_id) AS row_id, event_name AS raw_name, event_date AS day, lower(email) AS email, MAX(status = 'Attended') AS attended
FROM raw_event_attendees GROUP BY event_name, event_date, lower(email);

-- CRM leads without our own test submissions.
CREATE VIEW stg_lead AS
SELECT row_id, created AS day, utm_campaign AS raw_name, stage, COALESCE(NULLIF(amount, ''), 0) AS amount
FROM raw_crm_leads WHERE lower(email) NOT LIKE '%@panelwick.example';

-- Every source in one shape. "engagements" is the closest thing to a visit in each
-- channel: ad clicks, organic sessions, email clicks, event attendees.
-- Email opens are left out because privacy features inflate them.
-- Split in two because D1 limits how many SELECTs one UNION may hold.
CREATE VIEW fact_activity AS
SELECT 'google_ads' AS source, 'paid' AS src_channel, row_id, day, campaign AS raw_name, cost_micros / 1000000.0 AS spend, clicks AS engagements, conversions AS platform_leads, 0 AS crm_leads, 0 AS sqls, 0 AS pipeline FROM raw_google_ads
UNION ALL SELECT 'linkedin_ads', 'paid', row_id, day, raw_name, spend, clicks, leads, 0, 0, 0 FROM stg_linkedin
UNION ALL SELECT 'web_organic', 'organic', row_id, substr(date, 1, 4) || '-' || substr(date, 5, 2) || '-' || substr(date, 7, 2), landing_page, 0, sessions, 0, 0, 0, 0 FROM raw_web_organic
UNION ALL SELECT 'hubspot_email', 'email', row_id, substr(send_time, 1, 10), email_name, 0, clicks, 0, 0, 0, 0 FROM raw_hubspot_email;

CREATE VIEW fact_outcome AS
SELECT 'event_attendees' AS source, 'event' AS src_channel, row_id, day, raw_name, 0 AS spend, attended AS engagements, 0 AS platform_leads, 0 AS crm_leads, 0 AS sqls, 0 AS pipeline FROM stg_event
UNION ALL SELECT 'event_costs', 'event', c.row_id, (SELECT MIN(event_date) FROM raw_event_attendees a WHERE a.event_name = c.event_name), c.event_name, c.cost, 0, 0, 0, 0, 0 FROM raw_event_costs c
UNION ALL SELECT 'crm_leads', 'unattributed', row_id, day, raw_name, 0, 0, 0, 1, stage IN ('sql', 'opportunity'), amount FROM stg_lead;

CREATE VIEW fact AS SELECT * FROM fact_activity UNION ALL SELECT * FROM fact_outcome;

-- A name with no match is kept and labeled, so totals always tie back to the exports.
CREATE VIEW fact_mapped AS
SELECT f.*, date(f.day, 'weekday 0', '-6 days') AS week,
  COALESCE(n.campaign_key, CASE WHEN f.raw_name = '' THEN 'no_utm' ELSE 'unmapped' END) AS campaign_key,
  COALESCE(m.label, CASE WHEN f.raw_name = '' THEN 'No UTM on the lead' ELSE 'Unmapped campaign' END) AS label,
  COALESCE(m.channel, f.src_channel) AS channel
FROM fact f
LEFT JOIN name_lookup n ON n.norm = lower(replace(replace(replace(replace(f.raw_name, ' ', ''), '_', ''), '-', ''), '|', ''))
LEFT JOIN campaign_map m ON m.campaign_key = n.campaign_key;

CREATE VIEW channel_performance AS
SELECT week, channel, campaign_key, label, ROUND(SUM(spend), 2) AS spend, SUM(engagements) AS engagements, SUM(platform_leads) AS platform_leads,
  SUM(crm_leads) AS crm_leads, SUM(sqls) AS sqls, SUM(pipeline) AS pipeline
FROM fact_mapped GROUP BY week, channel, campaign_key, label;

-- What a person should look at before trusting the report.
CREATE VIEW data_issue AS
SELECT 'Unmapped campaign name' AS issue, raw_name || ' (' || source || ')' AS detail, COUNT(*) AS rows_affected, ROUND(SUM(spend), 2) AS spend,
  'Included in totals as "Unmapped campaign". Add it to campaign_alias.csv.' AS handling
FROM fact_mapped WHERE campaign_key = 'unmapped' GROUP BY raw_name, source
UNION ALL SELECT 'Lead with no UTM', 'crm_leads', COUNT(*), 0, 'Reported as "No UTM on the lead", never assigned to a channel.' FROM fact_mapped WHERE campaign_key = 'no_utm'
UNION ALL SELECT 'Row exported twice', 'linkedin_ads', (SELECT COUNT(*) FROM raw_linkedin_ads) - (SELECT COUNT(*) FROM stg_linkedin), NULL, 'One copy kept.'
UNION ALL SELECT 'Repeat event sign-up', 'event_attendees', (SELECT COUNT(*) FROM raw_event_attendees) - (SELECT COUNT(*) FROM stg_event), NULL, 'Counted once per person.'
UNION ALL SELECT 'Internal test lead', 'crm_leads', (SELECT COUNT(*) FROM raw_crm_leads) - (SELECT COUNT(*) FROM stg_lead), NULL, 'Removed.';
