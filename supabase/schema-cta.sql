-- Minerva CTA reminders: mentors assign CTAs (tasks) to newies, a Telegram
-- bot reminds them. Run once in Supabase SQL Editor, after schema.sql.
--
-- Personal data here: newie name, email, Telegram chat id/username.
-- RLS is ON with no policies: only the server (service role key) can read or
-- write. Nothing is reachable with the public anon key.

create table if not exists public.newies (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by text not null,
  email text not null unique check (email = lower(email) and char_length(email) <= 254),
  name text not null check (char_length(name) between 1 and 80),
  telegram_chat_id bigint unique,
  telegram_username text,
  telegram_linked_at timestamptz,
  -- One-time code for linking Telegram (t.me/<bot>?start=<code>), short-lived.
  link_code text unique,
  link_code_expires_at timestamptz
);

create table if not exists public.ctas (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  created_by text not null,
  title text not null check (char_length(title) between 1 and 120),
  description text check (char_length(description) <= 1000),
  link text check (link is null or link ~ '^https://'),
  due_at timestamptz not null
);

create table if not exists public.cta_assignments (
  id uuid primary key default gen_random_uuid(),
  cta_id uuid not null references public.ctas(id) on delete cascade,
  newie_id uuid not null references public.newies(id) on delete cascade,
  status text not null default 'open' check (status in ('open', 'done')),
  done_at timestamptz,
  -- When each notification went out (null = not yet). Used so a reminder is
  -- never sent twice, even if the daily job runs twice.
  notified_created_at timestamptz,
  reminded_h3_at timestamptz,
  reminded_h1_at timestamptz,
  reminded_d0_at timestamptz,
  unique (cta_id, newie_id)
);

create index if not exists cta_assignments_open_idx on public.cta_assignments (status) where status = 'open';
create index if not exists ctas_due_at_idx on public.ctas (due_at);

alter table public.newies enable row level security;
alter table public.ctas enable row level security;
alter table public.cta_assignments enable row level security;

-- Google Calendar event for the CTA (owned by Minerva's account, probies are
-- attendees). Null = not synced. Safe to run again.
alter table public.ctas add column if not exists gcal_event_id text;

-- ---------------------------------------------------------------------------
-- CTA progress tracking via Google Drive. Safe to run again.
-- A CTA can be bound to one content folder in the "Integrated" Drive folder.
-- Minerva lists that folder (read-only service account) to see whether the
-- probie uploaded a raw material and/or the content output.
-- ---------------------------------------------------------------------------
alter table public.ctas add column if not exists drive_folder_id text
  check (drive_folder_id is null or drive_folder_id ~ '^[A-Za-z0-9_-]{10,80}$');
alter table public.ctas add column if not exists drive_folder_path text
  check (drive_folder_path is null or char_length(drive_folder_path) <= 300);

-- Extra Google accounts a probie may upload with (AIESEC / work emails).
alter table public.newies add column if not exists alt_emails text[] not null default '{}';

-- New status "review": output found in Drive, waiting for the mentor.
alter table public.cta_assignments drop constraint if exists cta_assignments_status_check;
alter table public.cta_assignments add constraint cta_assignments_status_check
  check (status in ('open', 'review', 'done'));

alter table public.cta_assignments add column if not exists drive_status text
  check (drive_status is null or drive_status in ('no_files', 'rawmat_only', 'output_found'));
alter table public.cta_assignments add column if not exists drive_checked_at timestamptz;
-- What Minerva saw: file names/links/kinds and how sure the owner match is.
alter table public.cta_assignments add column if not exists drive_summary jsonb;
-- Sent-once markers (same pattern as reminded_*_at).
alter table public.cta_assignments add column if not exists review_notified_at timestamptz;
alter table public.cta_assignments add column if not exists mentor_alert_h1_at timestamptz;
alter table public.cta_assignments add column if not exists mentor_alert_d0_at timestamptz;
-- When the mentor sent a "review" back to "open": only files changed after
-- this moment move it to "review" again.
alter table public.cta_assignments add column if not exists returned_at timestamptz;

-- ---------------------------------------------------------------------------
-- Weekly mentor digest: opt-out preferences + sent-once log + review_at.
-- Mentor emails are stored only as 64-char HMAC-SHA256 hex keys, never raw.
-- Safe to run again.
-- ---------------------------------------------------------------------------
create table if not exists public.mentor_digest_prefs (
  mentor_key text primary key check (char_length(mentor_key) = 64),
  weekly_enabled boolean not null default true,
  updated_at timestamptz not null default now()
);

create table if not exists public.mentor_digest_log (
  mentor_key text not null check (char_length(mentor_key) = 64),
  week_key text not null check (week_key ~ '^[0-9]{4}-W[0-9]{2}$'),
  sent_at timestamptz not null default now(),
  primary key (mentor_key, week_key)
);

alter table public.mentor_digest_prefs enable row level security;
alter table public.mentor_digest_log enable row level security;

-- When an assignment first entered "review" (Drive output found or probie
-- requested review). Lets the digest show whether work was submitted on time
-- even while awaiting mentor review.
alter table public.cta_assignments add column if not exists review_at timestamptz;
