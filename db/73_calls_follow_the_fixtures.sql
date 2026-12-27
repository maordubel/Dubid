-- =====================================================================
-- DUBID · db/73_calls_follow_the_fixtures.sql — the provider is read when a match is on, not by the clock
-- ---------------------------------------------------------------------
-- A round spread over four days used to be read every hour, nights and empty days included.
-- Now, per league:
--   match      a match is being played (or ended a moment ago)            → every tick (10 minutes)
--   pre_match  the next kick-off is within two hours                      → hourly
--   round_pending  a match started and has no result, or the round is over
--                  and still waits to be published                        → hourly
--   heartbeat  a match within two days → every 6 hours; a quiet league    → every 12 hours
-- Idempotent.
-- =====================================================================
BEGIN;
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
  ), age AS (SELECT COALESCE(now() - (SELECT at FROM last_ok), INTERVAL '365 days') AS a
  ), m AS (
    SELECT w.gameweek_id, w.kickoff_at, w.status
      FROM core.weekly_matches w JOIN game.gameweeks g ON g.id = w.gameweek_id
     WHERE g.league_id = p_league_id
  )
  SELECT CASE
    WHEN EXISTS (SELECT 1 FROM m
                  WHERE m.kickoff_at <= now()
                    AND m.kickoff_at > now() - INTERVAL '4 hours'
                    AND m.status NOT IN ('postponed','abandoned')
                    AND (m.status <> 'finished' OR m.kickoff_at > now() - INTERVAL '3 hours')) THEN 'match'
    WHEN (SELECT a FROM age) >= INTERVAL '55 minutes'
     AND EXISTS (SELECT 1 FROM game.gameweeks g
                  WHERE g.league_id = p_league_id
                    AND (g.status IN ('locked','live','scoring')
                         OR (g.status = 'open' AND g.lock_at <= now()))
                    AND (EXISTS (SELECT 1 FROM m WHERE m.gameweek_id = g.id AND m.kickoff_at <= now()
                                    AND m.status IN ('scheduled','live'))
                         OR NOT EXISTS (SELECT 1 FROM m WHERE m.gameweek_id = g.id AND m.kickoff_at > now()
                                           AND m.status NOT IN ('postponed','abandoned')))) THEN 'round_pending'
    WHEN (SELECT a FROM age) >= INTERVAL '55 minutes'
     AND EXISTS (SELECT 1 FROM m WHERE m.kickoff_at > now() AND m.kickoff_at <= now() + INTERVAL '2 hours') THEN 'pre_match'
    WHEN (SELECT a FROM age) >= CASE WHEN EXISTS (SELECT 1 FROM m WHERE m.kickoff_at > now()
                                                     AND m.kickoff_at <= now() + INTERVAL '48 hours')
                                     THEN INTERVAL '6 hours' ELSE INTERVAL '12 hours' END THEN 'heartbeat'
  END;
$$;
REVOKE ALL ON FUNCTION game.ingest_league_due(UUID) FROM PUBLIC, anon, authenticated;
COMMIT;
