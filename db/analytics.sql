-- VittiMoney analytics rollup — DRAFT, NOT DEPLOYED.
-- Neon is for anonymous product analytics only, later, with fresh user consent.
-- This file deliberately contains NO user id, install id, session id, IP, UA,
-- timestamp finer than a day, free text, or any financial value.

-- One row per day x event x coarse cohort. Counts only.
create table if not exists public.analytics_daily_rollup (
  day           date    not null,
  event         text    not null check (event in (
    'profile_created', 'unlock_success', 'calculator_run', 'import_parsed',
    'insight_viewed', 'backup_exported', 'upgrade_clicked')),
  platform      text    not null check (platform in ('web', 'ios', 'android')),
  version_major smallint not null check (version_major between 1 and 255),
  age_band      text    not null,
  income_band   text    not null,
  savings_band  text    not null,
  n             integer not null check (n > 0),
  primary key (day, event, platform, version_major, age_band, income_band, savings_band)
);

-- Band columns are validated against the same allowlist as assets/js/analytics.js.
-- Anything outside these shapes is rejected at the edge before insert.
--   age_band     ^\d{1,2}-\d{1,2}$ | ^\d{2}\+$
--   income_band  ^₹?\d+(?:\.\d+)?(?:k|L|Cr)?(?:-₹?\d+(?:\.\d+)?(?:k|L|Cr)?|\+)?(?:\s*\/\s*month)?$
--   savings_band ^\d+(?:\.\d+)?-\d+(?:\.\d+)?%?$ | ^\d+(?:\.\d+)?%?\+?$

-- k-anonymity: collapse any cell below k=20 into a single 'other' cohort before
-- insert. A unique combination must never be stored. Optional: add small noise
-- to n when publishing dashboards.

-- Retention: hard-delete rows older than 13 months (run from a scheduled job).
-- delete from public.analytics_daily_rollup where day < current_date - interval '13 months';

-- No RLS policy referencing a user: there are no users in this table. Access is
-- limited to the ingest role and a read-only reporting role at the connection layer.
