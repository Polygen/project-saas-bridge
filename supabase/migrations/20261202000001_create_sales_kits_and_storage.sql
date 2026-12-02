-- BE-04: sales_kits table
create table if not exists public.sales_kits (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  title text not null,
  status text not null default 'draft' check (status in ('draft', 'processing', 'ready', 'failed')),
  source_url text,
  payload jsonb not null default '{}'::jsonb,
  file_path text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists idx_sales_kits_user_created
  on public.sales_kits (user_id, created_at desc);

create or replace function public.set_updated_at()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists trg_sales_kits_updated_at on public.sales_kits;
create trigger trg_sales_kits_updated_at
  before update on public.sales_kits
  for each row
  execute function public.set_updated_at();

alter table public.sales_kits enable row level security;

create policy "Users can view own sales_kits"
  on public.sales_kits for select
  to authenticated
  using ((select auth.uid()) = user_id);

create policy "Users can insert own sales_kits"
  on public.sales_kits for insert
  to authenticated
  with check ((select auth.uid()) = user_id);

create policy "Users can update own sales_kits"
  on public.sales_kits for update
  to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

create policy "Users can delete own sales_kits"
  on public.sales_kits for delete
  to authenticated
  using ((select auth.uid()) = user_id);

-- BE-05: private storage bucket
insert into storage.buckets (id, name, public)
values ('sales-kits', 'sales-kits', false)
on conflict (id) do nothing;

-- BE-06: storage RLS policies (objects scoped under <user_id>/...)
create policy "Users can view own sales-kit files"
  on storage.objects for select
  to authenticated
  using (
    bucket_id = 'sales-kits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can upload own sales-kit files"
  on storage.objects for insert
  to authenticated
  with check (
    bucket_id = 'sales-kits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can update own sales-kit files"
  on storage.objects for update
  to authenticated
  using (
    bucket_id = 'sales-kits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  )
  with check (
    bucket_id = 'sales-kits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

create policy "Users can delete own sales-kit files"
  on storage.objects for delete
  to authenticated
  using (
    bucket_id = 'sales-kits'
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
