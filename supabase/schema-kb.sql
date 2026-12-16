-- Minerva knowledge base (guideline PDFs) in Supabase: pgvector + full-text.
-- Run once in Supabase SQL Editor. Fill it with:
--   node --env-file=.env.local scripts/ingest-knowledge.mjs
--
-- RLS is ON with no policies: only the server (service role key) can read or
-- write. The public anon key can't reach anything.

create extension if not exists vector;

create table if not exists public.kb_documents (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  filename text not null,
  sha256 text not null,
  pages integer not null default 0,
  chunks integer not null default 0,
  ocr_pages integer not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.kb_chunks (
  id bigint generated always as identity primary key,
  document_id uuid not null references public.kb_documents(id) on delete cascade,
  chunk_index integer not null,
  page integer,
  content text not null,
  -- gemini-embedding-001 shortened to 768 dimensions (see lib/kb/embed.js)
  embedding vector(768) not null,
  -- 'simple' config: the guidelines mix English and Indonesian.
  fts tsvector generated always as (to_tsvector('simple', content)) stored
);

create index if not exists kb_chunks_embedding_idx on public.kb_chunks using hnsw (embedding vector_cosine_ops);
create index if not exists kb_chunks_fts_idx on public.kb_chunks using gin (fts);
create index if not exists kb_chunks_document_idx on public.kb_chunks (document_id);

alter table public.kb_documents enable row level security;
alter table public.kb_chunks enable row level security;

-- Hybrid search: meaning (vector) + exact words (full-text), merged with
-- Reciprocal Rank Fusion. Keyword terms are OR-ed, so an Indonesian question
-- still matches English text on shared terms ("press release", "GTa", "#037EF3").
create or replace function public.match_kb_chunks(
  query_embedding vector(768),
  query_text text,
  match_count integer default 10
)
returns table (id bigint, content text, page integer, document_name text, similarity double precision, score double precision)
language sql stable
set search_path = public, extensions
as $$
  with terms as (
    select string_agg(distinct w, ' | ') as q
    from unnest(regexp_split_to_array(lower(regexp_replace(coalesce(query_text, ''), '[^[:alnum:][:space:]#]', ' ', 'g')), '\s+')) as w
    where length(w) >= 3
  ),
  semantic as (
    select c.id, row_number() over (order by c.embedding <=> query_embedding) as rank,
           1 - (c.embedding <=> query_embedding) as similarity
    from public.kb_chunks c
    order by c.embedding <=> query_embedding
    limit greatest(match_count, 1) * 3
  ),
  keyword as (
    select c.id, row_number() over (order by ts_rank_cd(c.fts, to_tsquery('simple', t.q)) desc) as rank
    from public.kb_chunks c, terms t
    where t.q is not null and c.fts @@ to_tsquery('simple', t.q)
    order by ts_rank_cd(c.fts, to_tsquery('simple', t.q)) desc
    limit greatest(match_count, 1) * 3
  ),
  fused as (
    select coalesce(s.id, k.id) as id,
           s.similarity,
           coalesce(1.0 / (60 + s.rank), 0) + coalesce(1.0 / (60 + k.rank), 0) as score
    from semantic s full outer join keyword k on s.id = k.id
  )
  select c.id, c.content, c.page, d.name, f.similarity, f.score
  from fused f
  join public.kb_chunks c on c.id = f.id
  join public.kb_documents d on d.id = c.document_id
  order by f.score desc
  limit greatest(match_count, 1);
$$;

-- Only the server (service role) may run the search. RLS already returns
-- nothing to the public anon key; this also blocks calling the function at all.
revoke execute on function public.match_kb_chunks(vector, text, integer) from public, anon, authenticated;
grant execute on function public.match_kb_chunks(vector, text, integer) to service_role;
