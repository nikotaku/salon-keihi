-- 予約アプリ（AIR BODY GYM）の実績で歩合を計算するスタッフの設定。
-- ・session_fixed : 担当した初回体験 1本あたりの固定額（円）
-- ・single_rate   : 担当した都度払いの料金（指名料を除く）にかける％
-- ・ticket_rate   : その人が売ったチケットが使われた分（1回の金額 × 回数）にかける％
-- ・fee_rate      : 担当した回の指名料にかける％
-- 空欄（null）の項目は計算しない。オーナーだけが見る・直す。

create table if not exists public.salon_staff_pay_rules (
  staff_id uuid primary key references public.salon_staff(id) on delete cascade,
  booking_trainer_id uuid not null,
  session_fixed integer check (session_fixed >= 0),
  ticket_rate numeric(5,2) check (ticket_rate between 0 and 100),
  fee_rate numeric(5,2) check (fee_rate between 0 and 100),
  updated_at timestamptz not null default now()
);
alter table public.salon_staff_pay_rules enable row level security;
drop policy if exists salon_staff_pay_rules_owner on public.salon_staff_pay_rules;
create policy salon_staff_pay_rules_owner on public.salon_staff_pay_rules for all to authenticated
  using (public.salon_is_owner()) with check (public.salon_is_owner());

-- 予約アプリへのつなぎ先（URL・公開キー・実績を読むための鍵）。値はリポジトリに置かず、DBに直接入れる。
create table if not exists public.salon_integrations (
  name text primary key,
  url text not null,
  anon_key text not null,
  report_key text not null,
  updated_at timestamptz not null default now()
);
alter table public.salon_integrations enable row level security;
drop policy if exists salon_integrations_owner on public.salon_integrations;
create policy salon_integrations_owner on public.salon_integrations for select to authenticated
  using (public.salon_is_owner());

-- 都度払いは料金に％をかける（体験の固定額とは別）
alter table public.salon_staff_pay_rules add column if not exists single_rate numeric(5,2) check (single_rate between 0 and 100);
