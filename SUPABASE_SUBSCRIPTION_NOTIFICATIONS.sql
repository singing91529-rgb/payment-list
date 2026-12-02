-- Payment Hub 訂閱 Email／Web Push 通知資料表及排程
-- 只新增通知相關資料，不修改 subscription_items 原有欄位。

create table if not exists public.subscription_notification_preferences (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  email_enabled boolean not null default true,
  push_enabled boolean not null default false,
  notification_email text,
  notify_days integer[] not null default array[7,3,1]::integer[],
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint subscription_notification_days_allowed
    check (notify_days <@ array[0,1,3,7]::integer[] and cardinality(notify_days) between 1 and 4)
);

create table if not exists public.subscription_push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  endpoint text not null,
  p256dh text not null,
  auth text not null,
  created_at timestamptz not null default now(),
  last_seen_at timestamptz not null default now(),
  constraint subscription_push_owner_endpoint_unique unique(owner_id, endpoint)
);

create table if not exists public.subscription_notification_logs (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  item_id uuid not null references public.subscription_items(id) on delete cascade,
  charge_on date not null,
  days_before integer not null check (days_before >= 0),
  channel text not null check (channel in ('email','push')),
  status text not null default 'pending' check (status in ('pending','sent','failed','skipped')),
  error_message text,
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  constraint subscription_notification_once unique(item_id, charge_on, days_before, channel)
);

create index if not exists subscription_push_owner_idx on public.subscription_push_subscriptions(owner_id);
create index if not exists subscription_notification_logs_owner_created_idx on public.subscription_notification_logs(owner_id, created_at desc);
create index if not exists subscription_notification_logs_item_due_idx on public.subscription_notification_logs(item_id, charge_on);

alter table public.subscription_notification_preferences enable row level security;
alter table public.subscription_push_subscriptions enable row level security;
alter table public.subscription_notification_logs enable row level security;

drop policy if exists subscription_notification_preferences_admin_owner on public.subscription_notification_preferences;
create policy subscription_notification_preferences_admin_owner
on public.subscription_notification_preferences for all to authenticated
using (owner_id = auth.uid() and exists(select 1 from public.payment_admins pa where pa.user_id = auth.uid()))
with check (owner_id = auth.uid() and exists(select 1 from public.payment_admins pa where pa.user_id = auth.uid()));

drop policy if exists subscription_push_subscriptions_admin_owner on public.subscription_push_subscriptions;
create policy subscription_push_subscriptions_admin_owner
on public.subscription_push_subscriptions for all to authenticated
using (owner_id = auth.uid() and exists(select 1 from public.payment_admins pa where pa.user_id = auth.uid()))
with check (owner_id = auth.uid() and exists(select 1 from public.payment_admins pa where pa.user_id = auth.uid()));

drop policy if exists subscription_notification_logs_admin_owner_read on public.subscription_notification_logs;
create policy subscription_notification_logs_admin_owner_read
on public.subscription_notification_logs for select to authenticated
using (owner_id = auth.uid() and exists(select 1 from public.payment_admins pa where pa.user_id = auth.uid()));

grant select, insert, update, delete on public.subscription_notification_preferences to authenticated;
grant select, insert, update, delete on public.subscription_push_subscriptions to authenticated;
grant select on public.subscription_notification_logs to authenticated;

-- Supabase 排程：每日 16:05 UTC（台灣時間 00:05）檢查 7／3／1 天後的扣款。
-- 第一次執行需有 pg_cron、pg_net、Supabase Vault。若 extension 已啟用，create extension 不會重複建立。
create extension if not exists pg_cron with schema pg_catalog;
create extension if not exists pg_net with schema extensions;
create extension if not exists supabase_vault with schema vault;

-- 這三個值只存在 Vault，不放入網站前端。
do $$
begin
  if not exists (select 1 from vault.secrets where name = 'payment_hub_subscription_cron_secret') then
    perform vault.create_secret('REPLACE_WITH_SUBSCRIPTION_CRON_SECRET_FROM_SECRETS_SETUP', 'payment_hub_subscription_cron_secret');
  end if;
  if not exists (select 1 from vault.secrets where name = 'payment_hub_supabase_url') then
    perform vault.create_secret('https://jqcjtsphjcfbavnhhzqs.supabase.co', 'payment_hub_supabase_url');
  end if;
  if not exists (select 1 from vault.secrets where name = 'payment_hub_publishable_key') then
    perform vault.create_secret('sb_publishable_BUq_xoEIICw9JZWvBZWQOw_ymilaMa4', 'payment_hub_publishable_key');
  end if;
end $$;

-- cron.schedule 使用相同 job name 時會更新該排程，不會建立重複工作。
select cron.schedule(
  'payment-hub-subscription-reminders',
  '5 16 * * *',
  $job$
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'payment_hub_supabase_url') || '/functions/v1/subscription-notifications',
      headers := jsonb_build_object(
        'Content-Type', 'application/json',
        'apikey', (select decrypted_secret from vault.decrypted_secrets where name = 'payment_hub_publishable_key'),
        'x-cron-secret', (select decrypted_secret from vault.decrypted_secrets where name = 'payment_hub_subscription_cron_secret')
      ),
      body := jsonb_build_object('action', 'run'),
      timeout_milliseconds := 15000
    ) as request_id;
  $job$
);

-- 可用以下查詢確認排程建立成功：
-- select jobid, jobname, schedule, active from cron.job where jobname='payment-hub-subscription-reminders';
