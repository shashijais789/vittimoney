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
  -- 'other' is the single aggregate cohort used for rare cells.
  age_band      text    not null check (
    age_band = 'other' or age_band ~ '^\d{1,2}-\d{1,2}$' or age_band ~ '^\d{2}\+$'
  ),
  income_band   text    not null check (
    income_band = 'other' or income_band ~ (
      '^(₹0|₹\d+(?:\.\d+)?(?:k|L|Cr))\s*[-–—]\s*' ||
      '(₹0|₹\d+(?:\.\d+)?(?:k|L|Cr))(?:\s*\/\s*month)?$' ||
      '|^(₹0|₹\d+(?:\.\d+)?(?:k|L|Cr))\+(?:\s*\/\s*month)?$'
    )
  ),
  savings_band  text    not null check (
    savings_band = 'other' or
    savings_band ~ '^\d+(?:\.\d+)?-\d+(?:\.\d+)?%$|^\d+(?:\.\d+)?%\+?$'
  ),
  -- k=20 per identifiable cell. Ingest must collapse cells with n < 20 into
  -- the single 'other' cohort in every dimension before insert; this CHECK
  -- is the backstop and rejects partially anonymised rows.
  n             integer not null check (
    n > 0 and (
      n >= 20 or
      (age_band = 'other' and income_band = 'other' and savings_band = 'other')
    )
  ),
  primary key (day, event, platform, version_major, age_band, income_band, savings_band)
);

-- Band shapes match assets/js/analytics.js; the same allowlist must be enforced
-- at ingest before insert (the CHECKs above reject anything else).
--   age_band     ^\d{1,2}-\d{1,2}$ | ^\d{2}\+$
--   income_band  compact ₹ tokens only: ₹50k-₹1L, ₹2.5Cr+, optional "/month";
--                en/em dashes are accepted, unsuffixed exact amounts are not.
--   savings_band ^\d+(?:\.\d+)?-\d+(?:\.\d+)?%$ | ^\d+(?:\.\d+)?%\+?$

-- k-anonymity: collapse any cell below k=20 into a single 'other' cohort before
-- insert. A unique combination must never be stored. Optional: add small noise
-- to n when publishing dashboards. NOTE: `create table if not exists` does not
-- update existing tables, so legacy deployments need an explicit migration to
-- add these CHECKs before relying on them.

-- Retention: hard-delete rows older than 13 months (run from a scheduled job).
-- delete from public.analytics_daily_rollup where day < current_date - interval '13 months';

-- No RLS policy referencing a user: there are no users in this table. Access is
-- limited to the ingest role and a read-only reporting role at the connection layer.
