-- =====================================================================
-- The NEW GEN — พื้นที่เก็บไฟล์ & ล้างสลิปเก่า (หลังบ้านเมนู "แจ้งชำระเงิน" → "พื้นที่ & ล้างสลิป")
-- Run in Supabase → SQL Editor (after 16). Safe to run more than once.
--
-- What this adds (admin only, read + mark — nothing here deletes files by itself)
--   • admin_storage_usage(p_months)  storage used by the whole site (every bucket) + slip summary
--   • admin_slip_files()             every slip image with its size and the payment rows that use it
--   • admin_mark_slips_removed(...)  after the admin deleted slip images: marks those payment rows
--                                    (slip = null, data.slipRemovedAt) — only for files that are really gone
-- Safety
--   • every function checks public.is_admin(); the public cannot call them
--   • payment rows are never deleted; name, amount, dates, status and slip_hash stay
--     (slip_hash keeps the "same slip sent again" warning working)
--   • a slip file counts as "not used" only if no payment row points to it AND it is older than 24 hours
--     (so a parent who is sending right now is never affected)
-- =====================================================================

-- looking up "which payment uses this file" must stay fast as the table grows
create index if not exists payments_slip_idx on public.payments (slip);

create or replace function public.admin_storage_usage(p_months int default 12)
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
declare
  v_cut   timestamptz := now() - make_interval(months => greatest(coalesce(p_months, 12), 1));
  v_total bigint;
  v_files bigint;
  v_bk    jsonb;
  v_slip  jsonb;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;

  select coalesce(sum((o.metadata ->> 'size')::bigint), 0), count(*)
    into v_total, v_files
    from storage.objects o;

  select coalesce(jsonb_agg(jsonb_build_object('bucket', b.bucket_id, 'files', b.files, 'bytes', b.bytes) order by b.bytes desc), '[]'::jsonb)
    into v_bk
    from (select o.bucket_id, count(*) as files, coalesce(sum((o.metadata ->> 'size')::bigint), 0) as bytes
            from storage.objects o group by o.bucket_id) b;

  with f as (
    select o.name, coalesce((o.metadata ->> 'size')::bigint, 0) as bytes, o.created_at,
           (select count(*) from public.payments p where p.slip = 'private:payment-slips/' || o.name) as refs,
           (select count(*) from public.payments p where p.slip = 'private:payment-slips/' || o.name and p.status = 'pending') as pending,
           (select max(p.created_at) from public.payments p where p.slip = 'private:payment-slips/' || o.name) as last_at
      from storage.objects o
     where o.bucket_id = 'payment-slips'
  )
  select jsonb_build_object(
           'files', count(*),
           'bytes', coalesce(sum(bytes), 0),
           'oldFiles', count(*) filter (where refs > 0 and pending = 0 and last_at < v_cut),
           'oldBytes', coalesce(sum(bytes) filter (where refs > 0 and pending = 0 and last_at < v_cut), 0),
           'orphanFiles', count(*) filter (where refs = 0 and created_at < now() - interval '24 hours'),
           'orphanBytes', coalesce(sum(bytes) filter (where refs = 0 and created_at < now() - interval '24 hours'), 0))
    into v_slip
    from f;

  return jsonb_build_object('total', v_total, 'files', v_files, 'buckets', v_bk, 'slips', v_slip, 'months', greatest(coalesce(p_months, 12), 1));
end;
$$;

create or replace function public.admin_slip_files()
returns jsonb
language plpgsql
stable
security definer
set search_path = public
as $$
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  return coalesce((
    select jsonb_agg(jsonb_build_object(
             'name', o.name,
             'bytes', coalesce((o.metadata ->> 'size')::bigint, 0),
             'created_at', o.created_at,
             'refs', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'status', p.status, 'created_at', p.created_at) order by p.created_at)
                                 from public.payments p where p.slip = 'private:payment-slips/' || o.name), '[]'::jsonb))
           order by o.created_at)
      from storage.objects o
     where o.bucket_id = 'payment-slips'), '[]'::jsonb);
end;
$$;

-- call AFTER deleting the images through the Storage API; rows whose image still exists are left alone
create or replace function public.admin_mark_slips_removed(p_names text[])
returns int
language plpgsql
security definer
set search_path = public
as $$
declare v_n int;
begin
  if not public.is_admin() then raise exception 'NOT_ADMIN'; end if;
  if p_names is null or cardinality(p_names) = 0 then return 0; end if;
  if cardinality(p_names) > 5000 then raise exception 'TOO_MANY_ITEMS'; end if;
  update public.payments p
     set slip = null,
         data = p.data || jsonb_build_object('slipRemovedAt', now())
   where p.slip = any (select 'private:payment-slips/' || n from unnest(p_names) n)
     and not exists (select 1 from storage.objects o
                      where o.bucket_id = 'payment-slips' and 'private:payment-slips/' || o.name = p.slip);
  get diagnostics v_n = row_count;
  return v_n;
end;
$$;

revoke all on function public.admin_storage_usage(int) from public, anon;
revoke all on function public.admin_slip_files() from public, anon;
revoke all on function public.admin_mark_slips_removed(text[]) from public, anon;
grant execute on function public.admin_storage_usage(int) to authenticated;
grant execute on function public.admin_slip_files() to authenticated;
grant execute on function public.admin_mark_slips_removed(text[]) to authenticated;

-- Check (all should be true)
select
  exists (select 1 from pg_proc where proname = 'admin_storage_usage') as usage_ready,
  exists (select 1 from pg_proc where proname = 'admin_slip_files') as files_ready,
  exists (select 1 from pg_proc where proname = 'admin_mark_slips_removed') as mark_ready;
