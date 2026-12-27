-- db/71: a round never stays stuck; ingest is per league.
BEGIN;
SET search_path = game, core, public;
SELECT set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);

DO $$
DECLARE
  v_league UUID; v_season UUID; v_a UUID; v_b UUID; v_c UUID;
  v_ta UUID; v_tb UUID; r RECORD;
BEGIN
  INSERT INTO core.leagues (code, country_code, default_locale, text_direction, timezone, names, is_active)
  VALUES ('t71', 'IL', 'en', 'ltr', 'Europe/Athens', '{"he":{"full":"ט71"},"en":{"full":"T71"}}', TRUE) RETURNING id INTO v_league;
  INSERT INTO core.seasons (league_id, label, starts_on, ends_on, is_current) VALUES (v_league, 't71', current_date - 100, current_date + 200, TRUE) RETURNING id INTO v_season;
  INSERT INTO core.teams (country_code, names) VALUES ('IL','{"he":{"full":"א71"},"en":{"full":"A71"}}') RETURNING id INTO v_ta;
  INSERT INTO core.teams (country_code, names) VALUES ('IL','{"he":{"full":"ב71"},"en":{"full":"B71"}}') RETURNING id INTO v_tb;

  INSERT INTO game.gameweeks (season_id, number, code, names, lock_at, status)
  VALUES (v_season, 1, 'tt-1', '{"he":{"full":"1"},"en":{"full":"1"}}', now() - INTERVAL '50 days', 'scoring') RETURNING id INTO v_a;
  INSERT INTO game.gameweeks (season_id, number, code, names, lock_at, status)
  VALUES (v_season, 2, 'tt-2', '{"he":{"full":"2"},"en":{"full":"2"}}', now() + INTERVAL '5 days', 'draft') RETURNING id INTO v_b;
  INSERT INTO core.weekly_matches (gameweek_id, home_team_id, away_team_id, kickoff_at, status)
  VALUES (v_a, v_ta, v_tb, now() - INTERVAL '50 days', 'finished');

  ASSERT NOT game.round_blocked_by_previous(v_b), 'an old unfinished round must not block the next one';

  UPDATE core.weekly_matches SET kickoff_at = now() - INTERVAL '1 hour', status = 'live' WHERE gameweek_id = v_a;
  UPDATE game.gameweeks SET status = 'live', lock_at = now() - INTERVAL '1 day' WHERE id = v_a;
  ASSERT game.round_blocked_by_previous(v_b), 'a round being played keeps the screen';

  UPDATE game.gameweeks SET lock_at = now() + INTERVAL '20 hours' WHERE id = v_b;
  ASSERT NOT game.round_blocked_by_previous(v_b), 'a close deadline wins over a live round';

  UPDATE game.gameweeks SET status = 'open', lock_at = now() + INTERVAL '2 hours' WHERE id = v_a;
  ASSERT game.round_blocked_by_previous(v_b), 'one open round at a time';

  /* cadence */
  INSERT INTO game.ingest_sources (league_id, competition_365, enabled, gw_prefix) VALUES (v_league, 9971, TRUE, 'tt-')
  ON CONFLICT DO NOTHING;
  UPDATE core.weekly_matches SET kickoff_at = now() - INTERVAL '3 days', status = 'finished' WHERE gameweek_id = v_a;
  UPDATE game.gameweeks SET status = 'published' WHERE id = v_a;
  ASSERT game.ingest_league_due(v_league) = 'heartbeat', 'no run yet → due';
  INSERT INTO game.ingest_runs (source, phase, gw_code, status, started_at) VALUES ('t', 'sweep', 'tt-1', 'ok', now() - INTERVAL '2 hours');
  ASSERT game.ingest_league_due(v_league) IS NULL, 'quiet league is left alone';
  UPDATE game.gameweeks SET status = 'scoring' WHERE id = v_a;
  ASSERT game.ingest_league_due(v_league) = 'round_pending', 'a waiting round is checked hourly';
  UPDATE core.weekly_matches SET kickoff_at = now() - INTERVAL '1 hour' WHERE gameweek_id = v_a;
  ASSERT game.ingest_league_due(v_league) = 'match', 'a match in play is always due';
END $$;
ROLLBACK;
