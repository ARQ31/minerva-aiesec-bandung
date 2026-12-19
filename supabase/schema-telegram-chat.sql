-- Minerva chat in Telegram. RLS ON, no policies: service role only.

-- Short conversation memory: last turns per chat, deleted after 30 minutes idle.
-- chat_key is HMAC-SHA256 hex of the chat id so raw chat ids are not stored here.
create table if not exists public.tg_conversations (
  chat_key text primary key check (char_length(chat_key) = 64),
  messages jsonb not null default '[]'::jsonb,
  recent_log_ids jsonb not null default '[]'::jsonb,
  updated_at timestamptz not null default now()
);
create index if not exists tg_conversations_updated_idx on public.tg_conversations (updated_at);

-- Pending inline-button actions (callback_data is max 64 bytes, so the signed
-- action token is stored here and the button carries only a short random id).
create table if not exists public.tg_pending_actions (
  id text primary key check (char_length(id) between 16 and 32),
  chat_key text not null check (char_length(chat_key) = 64),
  token text not null check (char_length(token) <= 4000),
  overrides jsonb,
  expires_at timestamptz not null,
  created_at timestamptz not null default now()
);
create index if not exists tg_pending_actions_expires_idx on public.tg_pending_actions (expires_at);

-- Telegram webhook retries: each update_id is processed once.
create table if not exists public.tg_seen_updates (
  update_id bigint primary key,
  seen_at timestamptz not null default now()
);

alter table public.tg_conversations enable row level security;
alter table public.tg_pending_actions enable row level security;
alter table public.tg_seen_updates enable row level security;

-- Housekeeping (called daily by /api/cron/learning).
create or replace function public.purge_telegram_chat()
returns void
language sql
set search_path = public
as $$
  delete from public.tg_conversations where updated_at < now() - interval '30 minutes';
  delete from public.tg_pending_actions where expires_at < now();
  delete from public.tg_seen_updates where seen_at < now() - interval '1 day';
$$;

revoke execute on function public.purge_telegram_chat() from public, anon, authenticated;
grant execute on function public.purge_telegram_chat() to service_role;
