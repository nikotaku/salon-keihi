-- 売上に支払い方法（現金・QR・クレカ）を付ける（任意）
alter table public.salon_sales_entries add column if not exists pay_method text check (pay_method in ('cash','qr','card'));
