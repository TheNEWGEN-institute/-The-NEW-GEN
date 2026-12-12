-- =====================================================================
-- The NEW GEN — แจ้งชำระค่าเรียน (payment.html + หลังบ้านเมนู "แจ้งชำระเงิน")
-- Run in Supabase → SQL Editor (after 15). Safe to run more than once.
--
-- What this adds
--   • table public.payments          one row per payment notice (student info + slip)
--   • bucket payment-slips (PRIVATE)  slip images: the public can upload, only admin can view/delete
--   • submit_payment(p)               the ONLY way the public can write: checked + rate limited
--   • app_data key 'payment'          page settings (bank account, QR, lists) readable by the website
-- Security
--   • the public cannot read, change or delete any payment row or slip
--   • status is always 'pending' when sent; only admin can confirm/reject
--   • max 30 notices per phone number per day, max 1,000 per day for the whole site
-- =====================================================================

-- 1) Table -------------------------------------------------------------
create sequence if not exists public.payments_seq;

create table if not exists public.payments (
  id          text primary key,                       -- reference shown to the parent, e.g. PAY-261212-0042 (ปี ค.ศ. 2 หลัก + เดือน + วัน)
  created_at  timestamptz not null default now(),
  day         date not null default ((now() at time zone 'Asia/Bangkok')::date),
  status      text not null default 'pending' check (status in ('pending', 'confirmed', 'rejected')),
  data        jsonb not null,                         -- studentName, nickname, grade, school, phone, course, installment, amount, paidDate, paidTime, note
  slip        text,                                   -- private:payment-slips/<file>
  slip_hash   text,                                   -- to warn about the same slip sent twice
  admin_note  text not null default '',
  reviewed_at timestamptz
);
create index if not exists payments_created_idx on public.payments (created_at desc);
create index if not exists payments_status_idx on public.payments (status);
create index if not exists payments_slip_hash_idx on public.payments (slip_hash);

alter table public.payments enable row level security;
drop policy if exists "admin full access payments" on public.payments;
create policy "admin full access payments" on public.payments
  for all to authenticated
  using (public.is_admin())
  with check (public.is_admin());
revoke all on public.payments from anon;
grant select, update, delete on public.payments to authenticated;
revoke all on sequence public.payments_seq from anon;

create table if not exists public.payment_counts (
  day date primary key,
  n   int not null default 0
);
alter table public.payment_counts enable row level security;
drop policy if exists "admin full access payment_counts" on public.payment_counts;
create policy "admin full access payment_counts" on public.payment_counts
  for all to authenticated using (public.is_admin()) with check (public.is_admin());
revoke all on public.payment_counts from anon;

-- 2) Private bucket for slips -------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('payment-slips', 'payment-slips', false, 5242880, array['image/jpeg', 'image/png', 'image/webp'])
on conflict (id) do update
  set public = false,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

drop policy if exists "payment slips: anyone can upload" on storage.objects;
create policy "payment slips: anyone can upload" on storage.objects
  for insert to anon, authenticated
  with check (bucket_id = 'payment-slips' and name ~ '^slip-[0-9]+-[a-f0-9]{24}\.(jpg|jpeg|png|webp)$');

drop policy if exists "payment slips: admin can read" on storage.objects;
create policy "payment slips: admin can read" on storage.objects
  for select to authenticated
  using (bucket_id = 'payment-slips' and public.is_admin());

drop policy if exists "payment slips: admin can delete" on storage.objects;
create policy "payment slips: admin can delete" on storage.objects
  for delete to authenticated
  using (bucket_id = 'payment-slips' and public.is_admin());

-- 3) Public submit ---------------------------------------------------------
create or replace function public.submit_payment(p jsonb)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_today date := (now() at time zone 'Asia/Bangkok')::date;
  v_slip  text := nullif(p ->> 'slip', '');
  v_hash  text := nullif(p ->> 'slipHash', '');
  v_phone text := regexp_replace(coalesce(p ->> 'phone', ''), '\D', '', 'g');
  v_n     int;
  v_id    text;
  v_dup   text;
  v_data  jsonb;
  k       text;
begin
  if p is null or jsonb_typeof(p) <> 'object' then raise exception 'BAD_PAYLOAD'; end if;
  if octet_length(p::text) > 8000 then raise exception 'BAD_PAYLOAD_SIZE'; end if;
  if coalesce(trim(p ->> 'studentName'), '') = '' then raise exception 'BAD_STUDENT_NAME'; end if;
  if v_slip is null or v_slip !~ '^private:payment-slips/slip-[0-9]+-[a-f0-9]{24}\.(jpg|jpeg|png|webp)$' then raise exception 'BAD_SLIP'; end if;
  if v_hash is not null and v_hash !~ '^[a-f0-9]{64}$' then v_hash := null; end if;

  -- keep only known fields, each trimmed to a sane length
  v_data := '{}'::jsonb;
  foreach k in array array['studentName', 'nickname', 'grade', 'school', 'phone', 'course', 'installment', 'amount', 'paidDate', 'paidTime', 'note'] loop
    if p ? k then
      v_data := v_data || jsonb_build_object(k, left(trim(coalesce(p ->> k, '')), case when k = 'note' then 600 else 160 end));
    end if;
  end loop;

  -- spam limits
  insert into public.payment_counts (day, n) values (v_today, 1)
  on conflict (day) do update set n = public.payment_counts.n + 1
  returning n into v_n;
  if v_n > 1000 then raise exception 'TOO_MANY_TODAY'; end if;
  if length(v_phone) >= 9 and (
       select count(*) from public.payments
       where day = v_today and regexp_replace(coalesce(data ->> 'phone', ''), '\D', '', 'g') = v_phone
     ) >= 30 then
    raise exception 'TOO_MANY_TODAY';
  end if;

  -- same slip sent before? (still saved, admin sees a warning)
  if v_hash is not null then
    select id into v_dup from public.payments where slip_hash = v_hash order by created_at limit 1;
    if v_dup is not null then v_data := v_data || jsonb_build_object('duplicateOf', v_dup); end if;
  end if;

  v_id := 'PAY-' || to_char(now() at time zone 'Asia/Bangkok', 'YYMMDD') || '-' || lpad((nextval('public.payments_seq') % 10000)::text, 4, '0');
  while exists (select 1 from public.payments where id = v_id) loop
    v_id := 'PAY-' || to_char(now() at time zone 'Asia/Bangkok', 'YYMMDD') || '-' || lpad((nextval('public.payments_seq') % 10000)::text, 4, '0');
  end loop;

  insert into public.payments (id, data, slip, slip_hash) values (v_id, v_data, v_slip, v_hash);
  return jsonb_build_object('success', true, 'id', v_id);
end;
$$;

revoke all on function public.submit_payment(jsonb) from public;
grant execute on function public.submit_payment(jsonb) to anon, authenticated;

-- 4) Website can read the page settings (key 'payment'); writing stays admin-only
drop policy if exists "public can read site content" on public.app_data;
create policy "public can read site content" on public.app_data
  for select to anon, authenticated
  using (key in (
    'courses', 'tutors', 'tutorsQuote', 'reviews', 'achievements', 'videos', 'contact',
    'whyus', 'categories', 'privilege', 'home', 'about', 'enrollmentConfig',
    'popupCampaign', 'bundles', 'faq', 'schedule', 'payment'
  ));

-- Check (all should be true)
select
  exists (select 1 from pg_proc where proname = 'submit_payment') as submit_ready,
  exists (select 1 from storage.buckets where id = 'payment-slips' and public = false) as private_bucket_ready,
  (select position('''payment''' in pg_get_expr(polqual, polrelid)) > 0 from pg_policy where polname = 'public can read site content') as settings_readable;
