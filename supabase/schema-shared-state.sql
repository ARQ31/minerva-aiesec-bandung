-- Minerva shared state for serverless: rate limits, daily budget, answer
-- cache, single-use action claims. RLS ON, no policies; service role only.
-- Keys are SHA-256 hashes (no emails or IPs stored).

create table if not exists public.rate_counters (
  key_hash text not null check (char_length(key_hash) = 64),
  window_start timestamptz not null,
  count bigint not null default 0,
  expires_at timestamptz not null,
  primary key (key_hash, window_start)
);
create index if not exists rate_counters_expires_idx on public.rate_counters (expires_at);

create table if not exists public.answer_cache (
  key_hash text primary key check (char_length(key_hash) = 64),
  value jsonb not null,
  expires_at timestamptz not null
);
create index if not exists answer_cache_expires_idx on public.answer_cache (expires_at);

create table if not exists public.used_actions (
  action_id text primary key check (char_length(action_id) between 8 and 100),
  expires_at timestamptz not null
);
create index if not exists used_actions_expires_idx on public.used_actions (expires_at);

alter table public.rate_counters enable row level security;
alter table public.answer_cache enable row level security;
alter table public.used_actions enable row level security;

-- Atomic fixed-window counter. Adds p_amount and returns new total plus
-- seconds until expiry. When p_window_seconds <= 0 (used for pre-dated WIB
-- daily keys like daily:req:YYYY-MM-DD), uses a single epoch bucket so one
-- WIB day maps to one row instead of splitting at 00:00 UTC / 07:00 WIB.
create or replace function public.bump_counter(
  p_key_hash text,
  p_window_seconds integer,
  p_amount bigint default 1
)
returns table (total bigint, reset_in integer)
language plpgsql
set search_path = public
as $$
declare
  w_start timestamptz;
  exp_at timestamptz;
begin
  if p_window_seconds <= 0 then
    w_start := to_timestamp(0);
    exp_at := now() + interval '2 days';
  else
    w_start := to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds);
    exp_at := w_start + make_interval(secs => p_window_seconds);
  end if;

  insert into public.rate_counters as rc (key_hash, window_start, count, expires_at)
  values (p_key_hash, w_start, greatest(p_amount, 0), exp_at)
  on conflict (key_hash, window_start) do update
    set count = rc.count + greatest(p_amount, 0),
        expires_at = greatest(rc.expires_at, excluded.expires_at)
  returning rc.count, greatest(ceil(extract(epoch from (rc.expires_at - now())))::integer, 0)
  into total, reset_in;
  return next;
end;
$$;

-- Read a counter without changing it (daily token check).
create or replace function public.read_counter(p_key_hash text, p_window_seconds integer)
returns bigint
language sql stable
set search_path = public
as $$
  select coalesce((
    select count from public.rate_counters
    where key_hash = p_key_hash
      and window_start = case
        when p_window_seconds <= 0 then to_timestamp(0)
        else to_timestamp(floor(extract(epoch from now()) / p_window_seconds) * p_window_seconds)
      end
  ), 0)::bigint;
$$;

-- Single-use claim: true for exactly one caller.
create or replace function public.claim_action(p_action_id text, p_expires_at timestamptz)
returns boolean
language plpgsql
set search_path = public
as $$
begin
  insert into public.used_actions (action_id, expires_at) values (p_action_id, p_expires_at);
  return true;
exception when unique_violation then
  return false;
end;
$$;

-- Housekeeping (called by the daily cron).
create or replace function public.purge_shared_state()
returns void
language sql
set search_path = public
as $$
  delete from public.rate_counters where expires_at < now() - interval '1 day';
  delete from public.answer_cache where expires_at < now();
  delete from public.used_actions where expires_at < now();
$$;

revoke execute on function public.bump_counter(text, integer, bigint) from public, anon, authenticated;
revoke execute on function public.read_counter(text, integer) from public, anon, authenticated;
revoke execute on function public.claim_action(text, timestamptz) from public, anon, authenticated;
revoke execute on function public.purge_shared_state() from public, anon, authenticated;
grant execute on function public.bump_counter(text, integer, bigint) to service_role;
grant execute on function public.read_counter(text, integer) to service_role;
grant execute on function public.claim_action(text, timestamptz) to service_role;
grant execute on function public.purge_shared_state() to service_role;
