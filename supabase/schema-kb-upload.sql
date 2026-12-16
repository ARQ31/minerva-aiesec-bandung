-- Admin PDF upload for the knowledge base. RLS ON, no policies (service role only).
-- Safe to rerun in Supabase SQL Editor after supabase/schema-kb.sql.

-- Private bucket for uploaded PDFs (50 MB cap, PDFs only).
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('kb-uploads', 'kb-uploads', false, 52428800, array['application/pdf'])
on conflict (id) do update
set public = false, file_size_limit = 52428800, allowed_mime_types = array['application/pdf'];

create table if not exists public.kb_ingest_jobs (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  status text not null default 'awaiting_upload' check (status in
    ('awaiting_upload', 'extracting', 'ocr', 'embedding', 'ready', 'publishing', 'published', 'failed', 'cancelled')),
  doc_name text not null check (char_length(doc_name) between 1 and 120),
  filename text not null check (char_length(filename) between 1 and 200),
  storage_path text not null check (char_length(storage_path) <= 300),
  size_bytes integer check (size_bytes is null or size_bytes between 1 and 52428800),
  sha256 text check (sha256 is null or char_length(sha256) = 64),
  page_count integer,
  page_texts jsonb not null default '[]'::jsonb,
  ocr_queue integer[] not null default '{}',
  ocr_pages integer not null default 0,
  ocr_failed integer[] not null default '{}',
  chunk_count integer not null default 0,
  embedded_count integer not null default 0,
  replaces_document_id uuid,
  error text check (error is null or char_length(error) <= 300)
);
create index if not exists kb_ingest_jobs_created_idx on public.kb_ingest_jobs (created_at desc);

-- Chunks waiting for Publish (search never reads this table).
create table if not exists public.kb_staging_chunks (
  id bigint generated always as identity primary key,
  job_id uuid not null references public.kb_ingest_jobs(id) on delete cascade,
  chunk_index integer not null,
  page integer,
  content text not null,
  embedding vector(768),
  unique (job_id, chunk_index)
);

alter table public.kb_ingest_jobs enable row level security;
alter table public.kb_staging_chunks enable row level security;

-- Atomic publish: replace the document of the same name with the staged one
-- in one transaction, so search never sees a half-loaded document.
create or replace function public.publish_kb_job(p_job_id uuid)
returns uuid
language plpgsql
set search_path = public, extensions
as $$
declare
  j public.kb_ingest_jobs;
  new_id uuid;
begin
  select * into j from public.kb_ingest_jobs where id = p_job_id for update;
  if j.id is null or j.status <> 'ready' then raise exception 'job not ready'; end if;
  if exists (select 1 from public.kb_staging_chunks where job_id = p_job_id and embedding is null) then
    raise exception 'job has unembedded chunks';
  end if;
  delete from public.kb_documents where name = j.doc_name; -- chunks cascade
  insert into public.kb_documents (name, filename, sha256, pages, chunks, ocr_pages, updated_at)
  values (j.doc_name, j.filename, j.sha256, j.page_count, j.chunk_count, j.ocr_pages, now())
  returning id into new_id;
  insert into public.kb_chunks (document_id, chunk_index, page, content, embedding)
  select new_id, chunk_index, page, content, embedding
  from public.kb_staging_chunks
  where job_id = p_job_id
  order by chunk_index;
  delete from public.kb_staging_chunks where job_id = p_job_id;
  update public.kb_ingest_jobs
  set status = 'published', page_texts = '[]'::jsonb, updated_at = now()
  where id = p_job_id;
  return new_id;
end;
$$;

revoke execute on function public.publish_kb_job(uuid) from public, anon, authenticated;
grant execute on function public.publish_kb_job(uuid) to service_role;
