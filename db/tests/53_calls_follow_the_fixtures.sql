-- db/73: a league is read around its matches and left alone on the days between them
BEGIN;
DO $$
DECLARE v_l UUID; v_s UUID; v_g UUID; v_a UUID; v_b UUID; v_run UUID;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
  SELECT g.league_id, g.id, g.season_id INTO v_l, v_g, v_s FROM game.gameweeks g ORDER BY g.number LIMIT 1;
  SELECT id INTO v_a FROM core.teams ORDER BY id LIMIT 1;
  SELECT id INTO v_b FROM core.teams ORDER BY id DESC LIMIT 1;
  DELETE FROM core.weekly_matches WHERE gameweek_id IN (SELECT id FROM game.gameweeks WHERE league_id = v_l);
  UPDATE game.gameweeks SET status = 'published' WHERE league_id = v_l;
  UPDATE game.gameweeks SET status = 'live' WHERE id = v_g;
  INSERT INTO core.weekly_matches (gameweek_id, home_team_id, away_team_id, kickoff_at, status) VALUES
    (v_g, v_a, v_b, now() - INTERVAL '1 day', 'finished'),
    (v_g, v_b, v_a, now() + INTERVAL '3 days', 'scheduled');
  UPDATE game.ingest_runs SET started_at = now() - INTERVAL '60 days';
  INSERT INTO game.ingest_runs (source, phase, gw_code, status, started_at)
  SELECT 't', 'sweep', code, 'ok', now() - INTERVAL '7 hours' FROM game.gameweeks WHERE id = v_g RETURNING id INTO v_run;

  ASSERT game.ingest_league_due(v_l) IS NULL, 'an empty day between two matches of a round is quiet';
  UPDATE game.ingest_runs SET started_at = now() - INTERVAL '13 hours' WHERE id = v_run;
  ASSERT game.ingest_league_due(v_l) = 'heartbeat', 'twice a day even when nothing is near';
  UPDATE game.ingest_runs SET started_at = now() - INTERVAL '7 hours' WHERE id = v_run;
  UPDATE core.weekly_matches SET kickoff_at = now() + INTERVAL '30 hours' WHERE status = 'scheduled' AND gameweek_id = v_g;
  ASSERT game.ingest_league_due(v_l) = 'heartbeat', 'a near match: every six hours';

  UPDATE game.ingest_runs SET started_at = now() - INTERVAL '1 hour' WHERE id = v_run;
  UPDATE core.weekly_matches SET kickoff_at = now() + INTERVAL '90 minutes' WHERE status = 'scheduled' AND gameweek_id = v_g;
  ASSERT game.ingest_league_due(v_l) = 'pre_match', 'hourly before a kick-off';
  UPDATE core.weekly_matches SET kickoff_at = now() - INTERVAL '10 minutes' WHERE status = 'scheduled' AND gameweek_id = v_g;
  ASSERT game.ingest_league_due(v_l) = 'match', 'a match is on';
  UPDATE core.weekly_matches SET kickoff_at = now() - INTERVAL '6 hours' WHERE status = 'scheduled' AND gameweek_id = v_g;
  ASSERT game.ingest_league_due(v_l) = 'round_pending', 'a match without a result is asked about hourly';
  UPDATE core.weekly_matches SET status = 'finished' WHERE gameweek_id = v_g;
  ASSERT game.ingest_league_due(v_l) = 'round_pending', 'a finished round waits to be published';
  UPDATE game.gameweeks SET status = 'published' WHERE id = v_g;
  ASSERT game.ingest_league_due(v_l) IS NULL, 'a published round is quiet';
END $$;
ROLLBACK;
