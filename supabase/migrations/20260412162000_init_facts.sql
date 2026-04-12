create extension if not exists pgcrypto;
create extension if not exists vector;

create table if not exists public.facts (
  id uuid primary key default gen_random_uuid(),
  author_id uuid references auth.users not null,
  original_text text not null,
  normalized_text text not null,
  title varchar(60) not null,
  tags text[] not null default '{}',
  embedding vector(1536) not null,
  source varchar(20) not null default 'manual' check (source in ('manual', 'ai_dialog')),
  is_deleted boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists facts_embedding_idx
  on public.facts using ivfflat (embedding vector_cosine_ops)
  with (lists = 100);

create index if not exists facts_created_at_idx on public.facts (created_at desc);
create index if not exists facts_tags_idx on public.facts using gin (tags);

create or replace function public.match_facts(
  query_embedding vector(1536),
  match_threshold float,
  match_count int
)
returns table (
  id uuid,
  title varchar(60),
  original_text text,
  normalized_text text,
  tags text[],
  source varchar(20),
  author_id uuid,
  created_at timestamptz,
  similarity float
)
language sql
stable
as $$
  select
    f.id,
    f.title,
    f.original_text,
    f.normalized_text,
    f.tags,
    f.source,
    f.author_id,
    f.created_at,
    1 - (f.embedding <=> query_embedding) as similarity
  from public.facts f
  where
    f.is_deleted = false
    and 1 - (f.embedding <=> query_embedding) >= match_threshold
  order by f.embedding <=> query_embedding
  limit match_count;
$$;

grant execute on function public.match_facts(vector, float, int) to authenticated;

create or replace function public.soft_delete_fact(target_id uuid)
returns boolean
language plpgsql
security definer
set search_path = public
as $$
declare
  affected_rows int;
begin
  update public.facts
  set is_deleted = true
  where id = target_id
    and author_id = auth.uid()
    and is_deleted = false;

  get diagnostics affected_rows = row_count;
  return affected_rows > 0;
end;
$$;

revoke all on function public.soft_delete_fact(uuid) from public;
grant execute on function public.soft_delete_fact(uuid) to authenticated;

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists set_facts_updated_at on public.facts;
create trigger set_facts_updated_at
before update on public.facts
for each row
execute function public.set_updated_at();

alter table public.facts enable row level security;

grant usage on schema public to authenticated;
grant select, insert, update on public.facts to authenticated;

drop policy if exists "read facts" on public.facts;
create policy "read facts"
  on public.facts
  for select
  using (is_deleted = false);

drop policy if exists "insert own facts" on public.facts;
create policy "insert own facts"
  on public.facts
  for insert
  with check (auth.uid() = author_id);

drop policy if exists "update own facts" on public.facts;
create policy "update own facts"
  on public.facts
  for update
  using (auth.uid() = author_id)
  with check (auth.uid() = author_id);
