-- 0009_feed_cache_lean.sql — a stale copy travels only when somebody will use it (contract v14, 30.12.2026).
-- Why: Supabase's free plan gives 5 GB of egress a month. Every read of an expired key sent the whole copy (about 100 KB),
-- the reader then fetched the source anyway and dropped it: 2,620 of 2,933 reads on a match day (29.12.2026).
-- Now an expired copy is sent only when it can be the answer:
--   · somebody is refreshing the key right now (`claimed_until` in the future): the reader is told 'wait' and uses it;
--   · the last refresh did not finish (`claimed_until` left in the past): the source failed or the budget was spent.
-- Otherwise the answer is null and the reader goes to the source, as it always did. A fresh copy is unchanged, so are the
-- callers: ecosystem/feed/cache.ts reads null as "nothing to serve". A first failure is answered from the copy on the next read.
create or replace function shared.feed_cache_read(p_key text)
returns jsonb language plpgsql security definer set search_path = '' as $$
declare r core.feed_cache; v_fresh boolean;
begin
  select * into r from core.feed_cache where key = p_key;
  if r.key is null or r.payload is null or r.fetched_at is null then return null; end if;
  v_fresh := r.fetched_at + make_interval(secs => r.ttl_s) > now();
  if v_fresh then
    update core.feed_cache set hits = hits + 1 where key = p_key;
  elsif r.claimed_until is null then
    return null;
  end if;
  return jsonb_build_object('payload', r.payload, 'age_s', extract(epoch from now() - r.fetched_at)::int, 'fresh', v_fresh);
end $$;

create or replace function shared.feed_cache_begin(p_key text, p_host text, p_per_minute integer, p_app text)
returns text language plpgsql security definer set search_path = '' as $$
declare v_key text; v_used int;
begin
  insert into core.feed_cache as c (key, source, claimed_until, claimed_by)
  values (p_key, p_host, now() + interval '8 seconds', p_app)
  on conflict (key) do update
     set claimed_until = now() + interval '8 seconds', claimed_by = excluded.claimed_by
   where c.claimed_until is null or c.claimed_until < now()
  returning key into v_key;
  if v_key is null then return 'wait'; end if;

  insert into core.feed_budget as b (host, minute, used)
  values (p_host, date_trunc('minute', now()), 1)
  on conflict (host, minute) do update set used = b.used + 1
  returning used into v_used;
  if v_used > greatest(coalesce(p_per_minute, 30), 1) then
    update core.feed_budget set used = used - 1, denied = denied + 1
     where host = p_host and minute = date_trunc('minute', now());
    -- the claim is over but marked unfinished: the next read is answered from the last copy
    update core.feed_cache set claimed_until = now() - interval '1 second' where key = p_key;
    return 'over_budget';
  end if;

  if random() < 0.02 then
    delete from core.feed_budget where minute < now() - interval '2 days';
    delete from core.feed_cache where coalesce(fetched_at, now() - interval '1 day') < now() - interval '3 days';
  end if;
  return 'fetch';
end $$;

revoke all on function shared.feed_cache_read(text) from public, anon, authenticated;
revoke all on function shared.feed_cache_begin(text, text, integer, text) from public, anon, authenticated;
grant execute on function shared.feed_cache_read(text) to service_role;
grant execute on function shared.feed_cache_begin(text, text, integer, text) to service_role;

insert into shared.schema_migrations (app, version, name)
values ('ecosystem', '0009', 'feed_cache_lean')
on conflict (app, version) do nothing;
