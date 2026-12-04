-- 歩合のないスタッフ（担当として選べるが、歩合の画面には出さない）
alter table public.salon_staff add column if not exists commission_enabled boolean not null default true;
