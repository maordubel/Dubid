-- db/72 + ecosystem/sql/0007: two equal votes are a result, one vote is not, a tie is not
BEGIN;
DO $$
DECLARE v_m UUID; v_ref TEXT := 't52-1'; v_gw UUID; r RECORD; v JSONB;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
  SELECT g.id INTO v_gw FROM game.gameweeks g ORDER BY g.number LIMIT 1;
  UPDATE game.gameweeks SET status = 'live' WHERE id = v_gw;
  DELETE FROM core.weekly_matches WHERE gameweek_id = v_gw;
  INSERT INTO core.weekly_matches (gameweek_id, home_team_id, away_team_id, kickoff_at, status, home_goals, away_goals)
  SELECT v_gw, (SELECT id FROM core.teams ORDER BY id LIMIT 1), (SELECT id FROM core.teams ORDER BY id DESC LIMIT 1),
         now() - INTERVAL '3 hours', 'finished', 0, 1 RETURNING id INTO v_m;
  PERFORM core.provider_link('scores365', 'match', v_ref, v_m, NULL);

  PERFORM game.witness_register();
  ASSERT EXISTS (SELECT 1 FROM shared.witness_due(60) d WHERE d.ref = v_ref), 'a finished match is due';

  PERFORM shared.record_votes(ARRAY[v_ref], jsonb_build_array(
    jsonb_build_object('ref', v_ref, 'source', 'fifa', 'final', TRUE, 'hg', 1, 'ag', 3)));
  v := game.apply_confirmed_results();
  ASSERT (SELECT home_goals = 0 AND away_goals = 1 FROM core.weekly_matches WHERE id = v_m), 'one vote changes nothing';
  ASSERT NOT EXISTS (SELECT 1 FROM shared.witness_due(60) d WHERE d.ref = v_ref), 'just checked: not due again';

  PERFORM shared.record_votes(ARRAY[v_ref], jsonb_build_array(
    jsonb_build_object('ref', v_ref, 'source', 'espn', 'final', FALSE, 'hg', 0, 'ag', 1),
    jsonb_build_object('ref', v_ref, 'source', 'livescore', 'final', TRUE, 'hg', 1, 'ag', 3)));
  v := game.apply_confirmed_results();
  ASSERT (SELECT home_goals = 1 AND away_goals = 3 FROM core.weekly_matches WHERE id = v_m), 'two votes correct the half-time score';
  ASSERT EXISTS (SELECT 1 FROM game.audit_logs WHERE action = 'result_corrected' AND entity_id = v_m::TEXT), 'and it is on record';

  PERFORM shared.record_votes(ARRAY[v_ref], jsonb_build_array(
    jsonb_build_object('ref', v_ref, 'source', 'espn', 'final', TRUE, 'hg', 2, 'ag', 3),
    jsonb_build_object('ref', v_ref, 'source', 'scores365', 'final', TRUE, 'hg', 2, 'ag', 3)));
  SELECT * INTO r FROM shared.v_confirmed_results WHERE ref = v_ref;
  ASSERT NOT r.confirmed, 'two against two is not a result';
END $$;
ROLLBACK;
