-- Minerva self-learning: anonymous correction candidates + admin-reviewed lessons.
-- RLS ON, no policies: only the server (service role) can read or write.
create extension if not exists vector;

create table if not exists public.learning_candidates (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  conv_hash text check (conv_hash is null or char_length(conv_hash) = 64),
  origin text not null check (origin in ('chat', 'thumbs')),
  question text not null check (char_length(question) <= 1000),
  answer_excerpt text not null check (char_length(answer_excerpt) <= 1500),
  correction text not null check (char_length(correction) <= 1000),
  status text not null default 'pending' check (status in ('pending', 'processed', 'discarded'))
);
create index if not exists learning_candidates_due_idx on public.learning_candidates (created_at) where status = 'pending';

create table if not exists public.learned_lessons (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  lesson text not null check (char_length(lesson) between 1 and 500),
  topic text check (topic is null or char_length(topic) <= 80),
  embedding vector(768) not null,
  status text not null default 'pending_review'
    check (status in ('pending_review', 'approved', 'rejected', 'disabled')),
  support_count integer not null default 1,
  conflict_note text check (conflict_note is null or char_length(conflict_note) <= 300),
  examples jsonb not null default '[]'::jsonb,
  reviewed_at timestamptz
);
create index if not exists learned_lessons_embedding_idx on public.learned_lessons using hnsw (embedding vector_cosine_ops);
create index if not exists learned_lessons_status_idx on public.learned_lessons (status, updated_at desc);

alter table public.learning_candidates enable row level security;
alter table public.learned_lessons enable row level security;

-- Approved lessons closest to a question (used in answers).
create or replace function public.match_learned_lessons(
  query_embedding vector(768), match_count integer default 3, min_similarity double precision default 0.75
)
returns table (id uuid, lesson text, topic text, similarity double precision)
language sql stable set search_path = public, extensions
as $$
  select l.id, l.lesson, l.topic, 1 - (l.embedding <=> query_embedding) as similarity
  from public.learned_lessons l
  where l.status = 'approved' and 1 - (l.embedding <=> query_embedding) >= min_similarity
  order by l.embedding <=> query_embedding
  limit greatest(least(match_count, 10), 1);
$$;

-- Nearest lesson of any status (used to merge duplicates while processing).
create or replace function public.nearest_learned_lesson(query_embedding vector(768))
returns table (id uuid, status text, similarity double precision)
language sql stable set search_path = public, extensions
as $$
  select l.id, l.status, 1 - (l.embedding <=> query_embedding)
  from public.learned_lessons l
  order by l.embedding <=> query_embedding
  limit 1;
$$;

revoke execute on function public.match_learned_lessons(vector, integer, double precision) from public, anon, authenticated;
grant execute on function public.match_learned_lessons(vector, integer, double precision) to service_role;
revoke execute on function public.nearest_learned_lesson(vector) from public, anon, authenticated;
grant execute on function public.nearest_learned_lesson(vector) to service_role;

-- Key-value runtime settings controlled by admins at /admin (e.g. self_learning_capture).
create table if not exists public.app_settings (
  key text primary key check (char_length(key) between 1 and 80),
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.app_settings enable row level security;
