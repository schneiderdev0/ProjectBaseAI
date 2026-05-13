create table if not exists public.background_jobs (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users (id) on delete cascade,
  job_type text not null check (job_type in ('fact_create', 'search_answer')),
  status text not null default 'pending' check (status in ('pending', 'processing', 'completed', 'failed')),
  payload jsonb not null default '{}'::jsonb,
  result jsonb,
  error_message text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint background_jobs_payload_object check (jsonb_typeof(payload) = 'object')
);

create index if not exists background_jobs_user_status_created_idx
  on public.background_jobs (user_id, status, created_at desc);

drop trigger if exists set_background_jobs_updated_at on public.background_jobs;
create trigger set_background_jobs_updated_at
before update on public.background_jobs
for each row
execute function public.set_updated_at();

alter table public.background_jobs enable row level security;

grant select, insert, update on public.background_jobs to authenticated;

drop policy if exists "read own background_jobs" on public.background_jobs;
create policy "read own background_jobs"
  on public.background_jobs
  for select
  using (auth.uid() = user_id);

drop policy if exists "insert own background_jobs" on public.background_jobs;
create policy "insert own background_jobs"
  on public.background_jobs
  for insert
  with check (auth.uid() = user_id);

drop policy if exists "update own background_jobs" on public.background_jobs;
create policy "update own background_jobs"
  on public.background_jobs
  for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);
