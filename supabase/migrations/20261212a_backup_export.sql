-- Off-site database backup export (Dec 2026).
--
-- Supabase Pro keeps its own daily backups inside the project. These two
-- read-only functions let the weekly GitHub workflow (`.github/workflows/db-backup.yml`)
-- copy every public table out of the project, so a copy survives even if the
-- project itself is lost. Service role only; nothing here writes.
--
-- Additive: two new functions, no table or data changes.

create or replace function public.backup_list_tables()
returns table (table_name text, pk text[], est_rows bigint)
language sql
stable
security definer
set search_path = public, pg_catalog
as $$
  select
    c.relname::text,
    coalesce((
      select array_agg(a.attname::text order by array_position(i.indkey::int2[], a.attnum))
      from pg_index i
      join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
      where i.indrelid = c.oid and i.indisprimary
    ), '{}'::text[]),
    greatest(c.reltuples, 0)::bigint
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r'
  order by 1;
$$;

create or replace function public.backup_table_chunk(p_table text, p_offset integer, p_limit integer)
returns jsonb
language plpgsql
stable
security definer
set search_path = public, pg_catalog
set statement_timeout = '120s'
as $$
declare
  v_oid oid;
  v_order text;
  v_out jsonb;
begin
  select c.oid into v_oid
  from pg_class c
  join pg_namespace n on n.oid = c.relnamespace
  where n.nspname = 'public' and c.relkind = 'r' and c.relname = p_table;
  if v_oid is null then
    raise exception 'unknown table %', p_table using errcode = '42P01';
  end if;

  select string_agg(format('%I', a.attname), ', ' order by array_position(i.indkey::int2[], a.attnum))
    into v_order
  from pg_index i
  join pg_attribute a on a.attrelid = i.indrelid and a.attnum = any (i.indkey)
  where i.indrelid = v_oid and i.indisprimary;

  execute format(
    'select coalesce(jsonb_agg(to_jsonb(t)), ''[]''::jsonb) from (select * from public.%I order by %s offset %s limit %s) t',
    p_table,
    coalesce(v_order, 'ctid'),
    greatest(coalesce(p_offset, 0), 0),
    least(greatest(coalesce(p_limit, 1000), 1), 5000)
  ) into v_out;
  return v_out;
end;
$$;

revoke all on function public.backup_list_tables() from public, anon, authenticated;
revoke all on function public.backup_table_chunk(text, integer, integer) from public, anon, authenticated;
grant execute on function public.backup_list_tables() to service_role;
grant execute on function public.backup_table_chunk(text, integer, integer) to service_role;
