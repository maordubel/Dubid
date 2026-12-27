-- 0008_doors.sql — "what is open next door, right now" (contract v13, 27.12.2026).
-- One truth for every link between the apps: DUBID rounds that take a line-up, OFFSIDES matches with an arena a visitor
-- can join, and the FAN LIFE club page behind a team. A link promises only what is in here, and until `until`.
-- Teams are joined by provider id (core.external_refs), never by name: no id, no club, no link.
-- `stories` names the FAN LIFE clubs of an OFFSIDES match (home first), also after kick-off, when its arena is no longer a door.
-- `key` is DUBID's own number for a team (provider manual_json), so its screens can join without a second read.
-- Read-only, no person in it, nothing grows. The game schemas are bound at run time (plpgsql), so the file also installs
-- on a database that does not carry them; a missing schema is an empty list, not an error.
create or replace function shared.doors()
returns jsonb language plpgsql stable security definer set search_path = '' as $$
declare v_rounds jsonb := '[]'; v_matches jsonb := '[]'; v_clubs jsonb := '[]'; v_stories jsonb := '{}';
begin
  begin
    select coalesce(jsonb_agg(x order by x->>'until'), '[]') into v_rounds from (
      select jsonb_build_object('league', l.code, 'country', l.country_code, 'names', l.names, 'gw', g.code, 'round', g.number,
               'until', g.lock_at - interval '15 minutes', 'lockAt', g.lock_at, 'five', r.five, 'full', r.eleven) x
        from game.gameweeks g
        join core.leagues l on l.id = g.league_id and l.is_active
        cross join lateral (select coalesce((game.format_readiness(g.id, 'five')->>'canSubmit')::boolean, false) five,
                                   coalesce((game.format_readiness(g.id, 'full')->>'canSubmit')::boolean, false) eleven) r
       where g.is_current and g.status = 'open' and g.lock_at > now() + interval '15 minutes' and (r.five or r.eleven)) s;
  exception when undefined_table or undefined_function or undefined_column or invalid_schema_name then v_rounds := '[]';
  end;
  begin
    select coalesce(jsonb_agg(x order by x->>'until', x->>'home'), '[]') into v_matches from (
      select jsonb_build_object('id', m.id, 'ref', m.free_ref, 'home', m.home_team, 'away', m.away_team, 'league', m.league,
               'until', m.kickoff, 'arenas', a.n, 'fixture', f.id, 'homeTeam', f.home_team_id, 'awayTeam', f.away_team_id,
               'homeKey', hk.external_id, 'awayKey', ak.external_id) x
        from offsides.matches m
        cross join lateral (select count(*) n from offsides.arenas z where z.match_id = m.id and z.type = 'public'
                              and z.status = 'open' and not coalesce(z.archived, false) and z.password_hash is null) a
        left join core.external_refs e on e.provider = 'scores365' and e.entity_type = 'match' and e.external_id = m.free_ref
        left join core.fixtures f on f.id = e.entity_id
        left join core.external_refs hk on hk.provider = 'manual_json' and hk.entity_type = 'team' and hk.entity_id = f.home_team_id
        left join core.external_refs ak on ak.provider = 'manual_json' and ak.entity_type = 'team' and ak.entity_id = f.away_team_id
       where m.visible and m.status = 'scheduled' and coalesce(m.sport, 'football') = 'football' and a.n > 0
         and m.kickoff > now() and m.kickoff < now() + interval '7 days'
       order by m.kickoff limit 60) s;
  exception when undefined_table or undefined_function or undefined_column or invalid_schema_name then v_matches := '[]';
  end;
  begin
    select coalesce(jsonb_object_agg(s.id, s.clubs), '{}') into v_stories from (
      select m.id, jsonb_agg(c.external_id order by (c.entity_id = f.home_team_id) desc) clubs
        from offsides.matches m
        join core.external_refs e on e.provider = 'scores365' and e.entity_type = 'match' and e.external_id = m.free_ref
        join core.fixtures f on f.id = e.entity_id
        join core.external_refs c on c.provider = 'fanlife' and c.entity_type = 'team' and c.entity_id in (f.home_team_id, f.away_team_id)
       where m.visible and m.kickoff between now() - interval '4 days' and now() + interval '7 days'
       group by m.id) s;
  exception when undefined_table or undefined_function or undefined_column or invalid_schema_name then v_stories := '{}';
  end;
  select coalesce(jsonb_agg(jsonb_build_object('club', r.external_id, 'team', t.id, 'key', k.external_id, 'nameEn', t.name_en, 'nameHe', t.name_he)
                            order by r.external_id), '[]') into v_clubs
    from core.external_refs r join core.teams t on t.id = r.entity_id
    left join core.external_refs k on k.provider = 'manual_json' and k.entity_type = 'team' and k.entity_id = t.id
   where r.provider = 'fanlife' and r.entity_type = 'team';
  return jsonb_build_object('ok', true, 'at', now(), 'rounds', v_rounds, 'matches', v_matches, 'clubs', v_clubs, 'stories', v_stories);
end $$;

revoke all on function shared.doors() from public;
grant execute on function shared.doors() to anon, authenticated, service_role;

insert into shared.schema_migrations (app, version, name) values ('ecosystem', '0008', 'doors') on conflict do nothing;
