-- Minerva: anonymous chat logs + feedback for the /admin page.
-- Run once in Supabase: Dashboard > SQL Editor > New query > paste > Run.
--
-- No personal data is stored on purpose: no IP, no name, no email, no chat
-- history. Only the question, the answer and how it was produced.
-- Row Level Security is ON with no policies, so the public (anon) key can't
-- read or write anything. Only the server, with the service role key, can.

create table if not exists public.chat_logs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  question text not null check (char_length(question) <= 1000),
  answer text not null check (char_length(answer) <= 8000),
  source text,
  is_fallback boolean not null default false,
  fallback_reason text,
  tools text[] not null default '{}',
  widget text,
  model text,
  latency_ms integer,
  had_image boolean not null default false
);

create table if not exists public.feedback (
  log_id uuid primary key references public.chat_logs(id) on delete cascade,
  created_at timestamptz not null default now(),
  rating smallint not null check (rating in (-1, 1)),
  comment text check (char_length(comment) <= 500)
);

create index if not exists chat_logs_created_at_idx on public.chat_logs (created_at desc);
create index if not exists feedback_rating_idx on public.feedback (rating);

alter table public.chat_logs enable row level security;
alter table public.feedback enable row level security;

-- Optional: delete logs older than 180 days (run manually or schedule with pg_cron).
-- delete from public.chat_logs where created_at < now() - interval '180 days';
