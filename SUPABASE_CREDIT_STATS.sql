-- Payment Hub：刷卡統計進階功能（Supabase）
-- 請在 Supabase SQL Editor 以管理員執行一次。
-- 權限沿用現有 public.is_payment_admin() 管理員判斷函式。

create table if not exists public.credit_banks (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  bank_name text not null,
  credit_limit numeric(14,2) not null default 0 check (credit_limit >= 0),
  used_amount numeric(14,2) not null default 0 check (used_amount >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_cards (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  bank_id uuid not null references public.credit_banks(id) on delete restrict,
  card_name text not null,
  last4 char(4) not null,
  closing_day smallint not null check (closing_day between 1 and 31),
  due_day smallint not null check (due_day between 1 and 31),
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_installments (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references public.credit_cards(id) on delete restrict,
  item_name text not null,
  total_amount numeric(14,2) not null check (total_amount > 0),
  installment_count integer not null check (installment_count between 1 and 120),
  start_month text not null check (start_month ~ '^[0-9]{4}-[0-9]{2}$'),
  paid_count integer not null default 0 check (paid_count >= 0 and paid_count <= installment_count),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.credit_usage_history (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  bank_id uuid not null references public.credit_banks(id) on delete cascade,
  snapshot_month text not null check (snapshot_month ~ '^[0-9]{4}-[0-9]{2}$'),
  used_amount numeric(14,2) not null default 0 check (used_amount >= 0),
  credit_limit numeric(14,2) not null default 0 check (credit_limit >= 0),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, bank_id, snapshot_month)
);

create table if not exists public.credit_bills (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  card_id uuid not null references public.credit_cards(id) on delete restrict,
  bill_month text not null check (bill_month ~ '^[0-9]{4}-[0-9]{2}$'),
  bill_amount numeric(14,2) not null check (bill_amount >= 0),
  due_date date not null,
  paid_amount numeric(14,2) not null default 0 check (paid_amount >= 0 and paid_amount <= bill_amount),
  note text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique(owner_id, card_id, bill_month)
);

create table if not exists public.credit_reminders (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  reminder_key text not null,
  dismissed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique(owner_id, reminder_key)
);

-- 管理員限定讀寫；前端仍沿用既有 Payment Hub 管理員登入，不另設登入介面。
do $$ declare t text; begin
  foreach t in array array['credit_banks','credit_cards','credit_installments','credit_usage_history','credit_bills','credit_reminders'] loop
    execute format('alter table public.%I enable row level security',t);
    execute format('drop policy if exists %I on public.%I','Payment Hub admins manage '||t,t);
    execute format('create policy %I on public.%I for all to authenticated using (public.is_payment_admin()) with check (public.is_payment_admin())','Payment Hub admins manage '||t,t);
    execute format('grant select, insert, update, delete on public.%I to authenticated',t);
    execute format('revoke all on public.%I from anon',t);
  end loop;
end $$;

create index if not exists credit_cards_bank_id_idx on public.credit_cards(bank_id);
create index if not exists credit_bills_due_date_idx on public.credit_bills(due_date);
create index if not exists credit_installments_card_id_idx on public.credit_installments(card_id);
