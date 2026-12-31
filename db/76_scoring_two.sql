-- =====================================================================
--  db/76_scoring_two.sql — the data behind scoring 2, and no round scored on half a match
-- =====================================================================
--  1. gameweek_player_stats: blocks (for the defensive wall) and the star of the
--     match (top provider rating in a FINISHED match; equal ratings share it).
--  2. results: the app receives the same `actions` the server scores with, so
--     the number on the screen is the number in the table.
--  3. gameweek_fingerprint covers everything that is scored.
--  4. A finished match whose sheet stops at half-time is a missing sheet: it
--     holds the publication and is read again, also up to 10 days after it.
--     (Found 31.12.2026: 42 matches in 20 published rounds stopped at 45'.)
-- =====================================================================
BEGIN;
SET search_path = game, core, public;

CREATE OR REPLACE FUNCTION game.gameweek_player_stats(p_gameweek_id uuid)
RETURNS TABLE(player_id uuid, team_id uuid, "position" core."position", minutes smallint, goals smallint,
              assists smallint, own_goals smallint, yellow_cards smallint, red_cards smallint, saves smallint,
              penalties_saved smallint, penalties_missed smallint, goals_conceded smallint, clean_sheet boolean,
              actions jsonb)
LANGUAGE sql STABLE
SET search_path TO 'core', 'game', 'public'
AS $function$
  SELECT s.player_id, s.team_id,
         COALESCE(sq.position, p.primary_position, 'MID'::core.position),
         s.minutes, s.goals, s.assists, s.own_goals,
         s.yellow_cards, s.red_cards, s.saves,
         s.penalties_saved, s.penalties_missed,
         s.goals_conceded, s.clean_sheet,
         COALESCE((
           SELECT jsonb_object_agg(k, v)
             FROM jsonb_each(COALESCE(s.extra, '{}'::jsonb)) AS e(k, v)
            WHERE jsonb_typeof(v) = 'number' AND (v::TEXT)::NUMERIC > 0
              AND k = ANY (ARRAY['shots','shotsOnTarget','keyPasses','bigChancesCreated',
                                 'dribblesWon','tacklesWon','interceptions','clearances',
                                 'recoveries','aerialsWon','savesInsideBox','blocks'])
         ), '{}'::jsonb)
         || CASE WHEN m.status = 'finished' AND s.minutes > 0 AND r.mine IS NOT NULL AND r.mine = r.top
                 THEN '{"star": 1}'::jsonb ELSE '{}'::jsonb END
  FROM core.player_match_stats s
  JOIN core.weekly_matches m ON m.id = s.match_id
  JOIN core.players p        ON p.id = s.player_id
  LEFT JOIN LATERAL (
    SELECT position FROM core.squads
    WHERE player_id = s.player_id AND team_id = s.team_id AND valid_to IS NULL
    LIMIT 1
  ) sq ON TRUE
  LEFT JOIN LATERAL (
    SELECT max(x.v) FILTER (WHERE x.player_id = s.player_id) AS mine, max(x.v) AS top
      FROM (SELECT o.player_id,
                   CASE WHEN jsonb_typeof(o.extra->'providerRating') = 'number'
                        THEN (o.extra->>'providerRating')::NUMERIC END AS v
              FROM core.player_match_stats o
             WHERE o.match_id = s.match_id AND o.minutes > 0) x
  ) r ON TRUE
  WHERE m.gameweek_id = p_gameweek_id;
$function$;

DO $patch$
DECLARE v_def TEXT := replace(pg_get_functiondef('game.results(text)'::regprocedure), E'\r', ''); v_new TEXT;
BEGIN
  IF position('''actions''' IN v_def) > 0 THEN RETURN; END IF;
  v_new := replace(v_def, '''cleanSheet'',      st.clean_sheet,',
                          '''cleanSheet'',      st.clean_sheet,' || E'\n        ''actions'',         st.actions,');
  IF v_new = v_def THEN RAISE EXCEPTION 'db/76: results() performances not found'; END IF;
  EXECUTE v_new;
END
$patch$;

CREATE OR REPLACE FUNCTION game.gameweek_fingerprint(p_gw_code text)
RETURNS text
LANGUAGE sql STABLE
SET search_path TO 'core', 'game', 'public'
AS $function$
  SELECT md5(COALESCE(string_agg(x, '|' ORDER BY x), 'empty'))
  FROM (
    SELECT m.id::TEXT || ':' || m.status || ':' ||
           COALESCE(m.home_goals, -1)::TEXT || ':' || COALESCE(m.away_goals, -1)::TEXT AS x
      FROM core.weekly_matches m
      JOIN game.gameweeks g ON g.id = m.gameweek_id
     WHERE g.code = p_gw_code
    UNION ALL
    SELECT s.player_id::TEXT || ':' || s.minutes || ':' ||
           s.goals || ':' || s.assists || ':' || s.own_goals || ':' ||
           s.yellow_cards || ':' || s.red_cards || ':' || s.saves || ':' ||
           s.penalties_saved || ':' || s.penalties_missed || ':' ||
           s.goals_conceded || ':' || s.clean_sheet::TEXT || ':' ||
           /* scoring 2: the defensive wall and the star */
           COALESCE((s.actions->>'tacklesWon')::NUMERIC, 0) + COALESCE((s.actions->>'interceptions')::NUMERIC, 0)
             + COALESCE((s.actions->>'clearances')::NUMERIC, 0) + COALESCE((s.actions->>'blocks')::NUMERIC, 0) || ':' ||
           COALESCE(s.actions->>'recoveries', '0') || ':' || COALESCE(s.actions->>'star', '0')
      FROM game.gameweeks g
      CROSS JOIN LATERAL game.gameweek_player_stats(g.id) s
     WHERE g.code = p_gw_code
  ) t;
$function$;

/* A finished match has a full sheet when each team has eleven men, somebody
   stayed an hour, and the minutes add up. 700 leaves room for red cards and an
   unmapped player (990 is a full team); a half-time sheet is 495. */
CREATE OR REPLACE FUNCTION game.match_sheet_partial(p_match uuid)
RETURNS boolean
LANGUAGE sql STABLE
SET search_path TO 'core', 'game', 'public'
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM core.weekly_matches m
      CROSS JOIN LATERAL (VALUES (m.home_team_id), (m.away_team_id)) t(team_id)
      CROSS JOIN LATERAL (SELECT count(*) AS n, COALESCE(max(s.minutes), 0) AS top, COALESCE(sum(s.minutes), 0) AS total
                            FROM core.player_match_stats s
                           WHERE s.match_id = m.id AND s.team_id = t.team_id) q
     WHERE m.id = p_match AND m.status = 'finished'
       AND (q.n < 11 OR q.top < 60 OR q.total < 700));
$$;
REVOKE ALL ON FUNCTION game.match_sheet_partial(uuid) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION game.match_sheet_partial(uuid) TO service_role;

DO $patch$
DECLARE v_def TEXT := replace(pg_get_functiondef('game.ingest_check_match_coverage(text)'::regprocedure), E'\r', ''); v_new TEXT;
BEGIN
  IF position('match_sheet_partial' IN v_def) > 0 THEN RETURN; END IF;
  v_new := replace(v_def, 'SELECT * FROM cov WHERE h < 11 OR a < 11', 'SELECT * FROM cov WHERE game.match_sheet_partial(cov.id)');
  IF v_new = v_def THEN RAISE EXCEPTION 'db/76: coverage condition not found'; END IF;
  EXECUTE v_new;
END
$patch$;

CREATE OR REPLACE FUNCTION game.gameweek_needs_backfill()
RETURNS TABLE(code text, number integer, league_id uuid)
LANGUAGE sql STABLE
SET search_path TO 'game', 'core', 'public'
AS $function$
  SELECT g.code, g.number, g.league_id
    FROM game.gameweeks g
   WHERE g.league_id IS NOT NULL
     AND g.status <> 'archived'
     /* a published round is read again only for a partial sheet, and only while it can still be rescored */
     AND (g.status <> 'published' OR g.published_at > now() - INTERVAL '10 days')
     AND EXISTS (SELECT 1 FROM core.weekly_matches m WHERE m.gameweek_id = g.id)
     AND NOT EXISTS (
           SELECT 1 FROM core.weekly_matches m
            WHERE m.gameweek_id = g.id
              AND m.status NOT IN ('finished','postponed','abandoned')
              AND m.kickoff_at > now() - INTERVAL '3 hours')
     AND (
           EXISTS (SELECT 1 FROM core.weekly_matches m
                    WHERE m.gameweek_id = g.id AND m.status = 'finished'
                      AND game.match_sheet_partial(m.id))
        OR (g.status <> 'published'
            AND EXISTS (SELECT 1 FROM core.weekly_matches m
                         WHERE m.gameweek_id = g.id
                           AND m.status NOT IN ('finished','postponed','abandoned')))
         )
     AND (SELECT count(*) FROM game.audit_logs a
           WHERE a.action = 'lifecycle_backfill' AND a.entity = 'gameweek'
             AND a.entity_id = g.code
             AND a.created_at > now() - INTERVAL '24 hours') < CASE WHEN g.status = 'published' THEN 3 ELSE 10 END
   ORDER BY (g.status = 'published'), g.lock_at, g.number;
$function$;

COMMIT;
