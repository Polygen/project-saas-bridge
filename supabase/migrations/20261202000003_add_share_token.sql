alter table public.sales_kits add column if not exists share_token uuid not null default gen_random_uuid();
create unique index if not exists idx_sales_kits_share_token on public.sales_kits (share_token);
