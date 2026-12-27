-- =====================================================================
--  db/71_never_stuck.sql — a round never stays stuck, and ingest stays quiet
-- =====================================================================
--  Found on 27.12.2026: Israel round 10 and Spain round 11 sat in `scoring`
--  since the start of November because ONE picked player in each had no provider
--  link. That raised a permanent block alert, and because auto_advance refuses to
--  open a round while an earlier one is unfinished, eleven rounds were never
--  playable. The same stuck rounds kept ingest running every ten minutes, for all
--  four leagues, around the clock.
--
--   §1 A picked player who cannot be found on a full team sheet did not play.
--      24 hours after the last kick-off that becomes a recorded DNP (audited and
--      warned, never silent). Without a team sheet we wait 72 hours.
--   §2 An earlier round blocks the next one only while its own matches are still
--      being played, and never when the next deadline is less than 36 hours away.
--   §3 Each league is fetched when IT needs it: every tick around its matches,
--      hourly while a round waits for scoring, every six hours otherwise.
-- =====================================================================
BEGIN;
SET search_path = game, core, public;

-- ---------------------------------------------------------------------
-- §1 · coverage: unmapped players age into DNP instead of blocking forever
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION game.ingest_check_lineup_coverage(p_gw_code TEXT)
RETURNS INTEGER
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = core, game, public
SET statement_timeout = '60s'
AS $$
DECLARE v_gw UUID; v_missing JSONB; v_n INT; v_last TIMESTAMPTZ; v_aged JSONB;
BEGIN
  SELECT id INTO v_gw FROM game.gameweeks WHERE code = p_gw_code;
  IF v_gw IS NULL THEN RETURN 0; END IF;

  SELECT max(kickoff_at) INTO v_last FROM core.weekly_matches
   WHERE gameweek_id = v_gw AND status NOT IN ('postponed','abandoned');

  /* linked to the provider, the team sheet is in, and he is not on it → DNP now.
     Not linked → the same conclusion, once the sheet has had 24 hours to settle;
     no sheet at all → 72 hours. */
  WITH picked AS (
    SELECT DISTINCT s.player_id, s.team_id
      FROM game.user_lineups ul
      JOIN game.user_lineup_slots s ON s.lineup_id = ul.id
     WHERE ul.gameweek_id = v_gw AND ul.status IN ('submitted','locked','scored')
  ), judged AS (
    SELECT m.id AS match_id, p.player_id, p.team_id,
           EXISTS (SELECT 1 FROM core.external_refs r
                    WHERE r.provider = 'scores365' AND r.entity_type = 'player'
                      AND r.entity_id = p.player_id) AS linked,
           (SELECT count(*) FROM core.player_match_stats x
             WHERE x.match_id = m.id AND x.team_id = p.team_id) >= 11 AS sheet
      FROM picked p
      JOIN core.weekly_matches m
        ON m.gameweek_id = v_gw AND m.status = 'finished'
       AND (m.home_team_id = p.team_id OR m.away_team_id = p.team_id)
     WHERE NOT EXISTS (SELECT 1 FROM core.player_match_stats x
                        WHERE x.match_id = m.id AND x.player_id = p.player_id)
  ), ins AS (
    INSERT INTO core.player_match_stats (match_id, player_id, team_id, minutes, started, extra)
    SELECT match_id, player_id, team_id, 0, FALSE,
           CASE WHEN linked AND sheet THEN jsonb_build_object('auto_dnp', TRUE)
                ELSE jsonb_build_object('auto_dnp', TRUE, 'reason',
                       CASE WHEN sheet THEN 'not_on_team_sheet' ELSE 'no_team_sheet' END) END
      FROM judged
     WHERE (linked AND sheet)
        OR (sheet     AND v_last < now() - INTERVAL '24 hours')
        OR (NOT sheet AND v_last < now() - INTERVAL '72 hours')
    ON CONFLICT (match_id, player_id) DO NOTHING
    RETURNING player_id, extra
  )
  SELECT jsonb_agg(jsonb_build_object('player', core.ext_code('player', i.player_id),
                                      'nameHe', pl.name_he, 'reason', i.extra->>'reason'))
    INTO v_aged
    FROM ins i JOIN core.players pl ON pl.id = i.player_id
   WHERE i.extra ? 'reason';

  IF v_aged IS NOT NULL THEN
    INSERT INTO game.ingest_alerts (gw_code, kind, severity, detail)
    VALUES (p_gw_code, 'aged_into_dnp', 'warn', jsonb_build_object('players', v_aged))
    ON CONFLICT DO NOTHING;
    INSERT INTO game.audit_logs (actor, action, entity, entity_id, new_value)
    VALUES (game.actor_label(), 'auto_dnp_aged', 'gameweek', p_gw_code, jsonb_build_object('players', v_aged));
  END IF;

  /* what is still missing blocks, but only inside the window above */
  WITH picked AS (
    SELECT DISTINCT sl.player_id, sl.team_id
      FROM game.user_lineups ul
      JOIN game.user_lineup_slots sl ON sl.lineup_id = ul.id
     WHERE ul.gameweek_id = v_gw AND ul.status IN ('submitted','locked','scored')
  )
  SELECT jsonb_agg(jsonb_build_object('player', core.ext_code('player', p.player_id), 'nameHe', pl.name_he)),
         count(*)
    INTO v_missing, v_n
    FROM picked p
    JOIN core.weekly_matches m
      ON m.gameweek_id = v_gw AND m.status = 'finished'
     AND (m.home_team_id = p.team_id OR m.away_team_id = p.team_id)
    JOIN core.players pl ON pl.id = p.player_id
   WHERE NOT EXISTS (SELECT 1 FROM core.player_match_stats s
                      WHERE s.match_id = m.id AND s.player_id = p.player_id);
  v_n := COALESCE(v_n, 0);

  IF v_n > 0 THEN
    INSERT INTO game.ingest_alerts (gw_code, kind, severity, detail)
    VALUES (p_gw_code, 'unmapped_in_lineup', 'block',
            jsonb_build_object('count', v_n, 'players', v_missing))
    ON CONFLICT DO NOTHING;
    UPDATE game.ingest_unmapped SET blocking = TRUE
     WHERE resolved_at IS NULL AND entity_type = 'player';
  ELSE
    UPDATE game.ingest_alerts
       SET cleared_at = now(), cleared_by = 'auto:dnp'
     WHERE gw_code = p_gw_code AND kind = 'unmapped_in_lineup' AND cleared_at IS NULL;
  END IF;

  RETURN v_n;
END;
$$;

-- ---------------------------------------------------------------------
-- §2 · opening the next round
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION game.round_blocked_by_previous(p_gw UUID)
RETURNS BOOLEAN
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = game, core, public
AS $$
  SELECT EXISTS (
    SELECT 1
      FROM game.gameweeks g
      JOIN game.gameweeks p ON p.season_id = g.season_id AND p.number < g.number
     WHERE g.id = p_gw
       AND ( /* still taking picks: one open round at a time */
             (p.status = 'open' AND p.lock_at > now())
             /* still being played: its screen stays, unless the next deadline is close */
          OR (p.status IN ('open','locked','live','scoring')
              AND g.lock_at > now() + INTERVAL '36 hours'
              AND (SELECT max(m.kickoff_at) FROM core.weekly_matches m
                    WHERE m.gameweek_id = p.id
                      AND m.status NOT IN ('postponed','abandoned')) > now() - INTERVAL '12 hours')));
$$;
REVOKE ALL ON FUNCTION game.round_blocked_by_previous(UUID) FROM PUBLIC, anon, authenticated;

/* Patch the live auto_advance in place: only the condition changes. */
DO $patch$
DECLARE
  v_def TEXT := replace(pg_get_functiondef('game.auto_advance()'::regprocedure), E'\r', '');
  v_new TEXT;
BEGIN
  IF position('round_blocked_by_previous' IN v_def) > 0 THEN RETURN; END IF;
  v_new := regexp_replace(v_def,
    'AND NOT EXISTS \(SELECT 1 FROM game\.gameweeks p\s+WHERE p\.number < g\.number.*?''scoring''\)\)',
    'AND NOT game.round_blocked_by_previous(g.id)');
  IF v_new = v_def THEN RAISE EXCEPTION 'db/71: auto_advance condition not found'; END IF;
  EXECUTE v_new;
END
$patch$;

-- ---------------------------------------------------------------------
-- §3 · per-league cadence
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION game.ingest_league_due(p_league_id UUID)
RETURNS TEXT
LANGUAGE sql STABLE SECURITY DEFINER
SET search_path = game, core, public
AS $$
  WITH last_ok AS (
    SELECT max(r.started_at) AS at
      FROM game.ingest_runs r
     WHERE r.status IN ('ok','partial')
       AND r.gw_code LIKE COALESCE((SELECT s.gw_prefix FROM game.ingest_sources s
                                     WHERE s.league_id = p_league_id), 'gw-') || '%'
  ), age AS (SELECT COALESCE(now() - (SELECT at FROM last_ok), INTERVAL '365 days') AS a)
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM core.weekly_matches m
                   JOIN game.gameweeks g ON g.id = m.gameweek_id
                  WHERE g.league_id = p_league_id
                    AND m.kickoff_at <= now()
                    AND m.kickoff_at > now() - INTERVAL '4 hours') THEN 'match'
    WHEN (SELECT a FROM age) >= INTERVAL '55 minutes'
     AND EXISTS (SELECT 1 FROM game.gameweeks g
                  WHERE g.league_id = p_league_id
                    AND (g.status IN ('locked','live','scoring')
                         OR (g.status = 'open' AND g.lock_at <= now()))) THEN 'round_pending'
    WHEN (SELECT a FROM age) >= INTERVAL '6 hours' THEN 'heartbeat'
  END;
$$;
REVOKE ALL ON FUNCTION game.ingest_league_due(UUID) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION game.ingest_should_run()
RETURNS BOOLEAN
LANGUAGE sql STABLE
SET search_path = game, core, public
AS $$
  SELECT COALESCE((SELECT enabled FROM game.ingest_config WHERE id), FALSE)
     AND EXISTS (SELECT 1 FROM game.ingest_sources i
                  WHERE i.enabled AND game.ingest_league_due(i.league_id) IS NOT NULL);
$$;

/* Patch the live ingest_tick: a scheduled tick skips a league that is not due.
   A tick somebody asked for (any origin but 'cron') still fetches every league. */
DO $patch$
DECLARE
  v_def TEXT := replace(pg_get_functiondef('game.ingest_tick(text)'::regprocedure), E'\r', '');
  v_new TEXT;
BEGIN
  IF position('ingest_league_due' IN v_def) > 0 THEN RETURN; END IF;
  v_new := replace(v_def, E'LOOP\n    SELECT * INTO t FROM game.ingest_target(s.id);',
    E'LOOP\n    CONTINUE WHEN COALESCE(p_origin, ''cron'') = ''cron'' AND game.ingest_league_due(s.id) IS NULL;\n    SELECT * INTO t FROM game.ingest_target(s.id);');
  IF v_new = v_def THEN RAISE EXCEPTION 'db/71: ingest_tick loop not found'; END IF;
  v_def := v_new;
  v_new := replace(v_def, 'IF NOT game.ingest_should_run() THEN',
    'IF NOT COALESCE((SELECT enabled FROM game.ingest_config WHERE id), FALSE)
     OR (COALESCE(p_origin, ''cron'') = ''cron'' AND NOT game.ingest_should_run()) THEN');
  IF v_new = v_def THEN RAISE EXCEPTION 'db/71: ingest_tick gate not found'; END IF;
  EXECUTE v_new;
END
$patch$;

/* The daily job was a second copy of the tick; the six-hour heartbeat covers it. */
DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'dubid-ingest-daily';
  END IF;
END
$cron$;

COMMIT;
