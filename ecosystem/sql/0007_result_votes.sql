-- ecosystem 0007 · result votes (contract v11, 27.12.2026)
-- One provider can be down, and it can be quietly wrong: for two months a half-time score was stored as a final
-- result. Every finished match either game cares about is now checked against four free sources that need no key
-- (365scores, FIFA, LiveScore, ESPN). Two equal final votes, with no equal-sized camp against them, are a result.
-- The key is the 365scores game id, which both games already hold. Rows live 21 days (about 60 matches a week,
-- well under 1 MB). Idempotent: safe to run again.

create table if not exists core.result_watch (
  ref        text primary key,
  home       text not null,
  away       text not null,
  kickoff    timestamptz not null,
  apps       text[] not null default '{}',
  checked_at timestamptz,
  checks     int not null default 0
);
create index if not exists result_watch_kickoff_idx on core.result_watch (kickoff);

create table if not exists core.result_votes (
  ref        text not null references core.result_watch(ref) on delete cascade,
  source     text not null check (source in ('scores365','fifa','livescore','espn')),
  their_ref  text,
  final      boolean not null default false,
  hg         smallint,
  ag         smallint,
  seen_at    timestamptz not null default now(),
  primary key (ref, source)
);
alter table core.result_watch enable row level security;
alter table core.result_votes enable row level security;
revoke all on core.result_watch, core.result_votes from public, anon, authenticated;

-- an app registers the matches it wants confirmed; retention rides along
create or replace function shared.watch_results(p_app text, p_rows jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  if not shared._is_app(p_app) then raise exception 'BAD_APP'; end if;
  insert into core.result_watch as w (ref, home, away, kickoff, apps)
  select distinct on (r->>'ref') r->>'ref', r->>'home', r->>'away', (r->>'kickoff')::timestamptz, array[p_app]
    from jsonb_array_elements(coalesce(p_rows, '[]'::jsonb)) r
   where coalesce(r->>'ref', '') <> '' and coalesce(r->>'home', '') <> '' and coalesce(r->>'away', '') <> ''
     and r->>'kickoff' is not null
  on conflict (ref) do update
     set kickoff = excluded.kickoff,
         apps = case when p_app = any (w.apps) then w.apps else w.apps || p_app end
   where w.kickoff is distinct from excluded.kickoff or not (p_app = any (w.apps));
  get diagnostics v_n = row_count;
  delete from core.result_watch where kickoff < now() - interval '21 days';
  return v_n;
end $$;

-- the verdict per match: `votes` equal final votes for hg:ag, out of `voters`
create or replace view shared.v_confirmed_results as
with c as (
  select ref, hg, ag, count(*)::int as votes, array_agg(source order by source) as sources
    from core.result_votes where final and hg is not null and ag is not null group by ref, hg, ag
), r as (
  select c.*, sum(votes) over (partition by ref)::int as voters,
         row_number() over (partition by ref order by votes desc) as rn,
         lead(votes) over (partition by ref order by votes desc) as runner_up
    from c
)
select r.ref, w.kickoff, w.apps, r.hg, r.ag, r.votes, r.voters, r.sources,
       (r.votes >= 2 and r.votes > coalesce(r.runner_up, 0)) as confirmed
  from r join core.result_watch w using (ref) where r.rn = 1;
revoke all on shared.v_confirmed_results from public, anon, authenticated;

-- which matches still need a look: over, not confirmed yet; often at first, hourly later, for three days
create or replace function shared.witness_due(p_limit int default 30)
returns table (ref text, home text, away text, kickoff timestamptz)
language sql stable security definer set search_path = '' as $$
  select w.ref, w.home, w.away, w.kickoff
    from core.result_watch w
   where w.kickoff between now() - interval '72 hours' and now() - interval '108 minutes'
     and not exists (select 1 from shared.v_confirmed_results c where c.ref = w.ref and c.confirmed)
     and (w.checked_at is null
          or w.checked_at < now() - case when w.kickoff > now() - interval '5 hours' then interval '9 minutes'
                                         else interval '55 minutes' end)
   order by w.kickoff
   limit greatest(1, least(coalesce(p_limit, 30), 60));
$$;

create or replace function shared.record_votes(p_checked text[], p_votes jsonb)
returns int language plpgsql security definer set search_path = '' as $$
declare v_n int;
begin
  update core.result_watch set checked_at = now(), checks = checks + 1 where ref = any (p_checked);
  insert into core.result_votes as v (ref, source, their_ref, final, hg, ag, seen_at)
  select r->>'ref', r->>'source', r->>'theirRef', coalesce((r->>'final')::boolean, false),
         (r->>'hg')::smallint, (r->>'ag')::smallint, now()
    from jsonb_array_elements(coalesce(p_votes, '[]'::jsonb)) r
   where exists (select 1 from core.result_watch w where w.ref = r->>'ref')
  on conflict (ref, source) do update
     set their_ref = excluded.their_ref, final = excluded.final, hg = excluded.hg, ag = excluded.ag, seen_at = now();
  get diagnostics v_n = row_count;
  return v_n;
end $$;

revoke all on function shared.watch_results(text, jsonb), shared.witness_due(int), shared.record_votes(text[], jsonb)
  from public, anon, authenticated;
grant execute on function shared.witness_due(int), shared.record_votes(text[], jsonb) to service_role;
