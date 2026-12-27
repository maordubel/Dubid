-- =====================================================================
--  DUBID · db/72 — the second opinion
--
--  1. The results DUBID stores are confirmed against free sources
--     (ecosystem/sql/0007 + ecosystem/feed/second.ts). A confirmed result
--     corrects a wrong or missing one by itself.
--  2. A finished match with no team sheet gets one from FIFA.
--  3. Data that moved after publishing is re-scored by itself.
--  Runs twice cleanly.
-- =====================================================================
BEGIN;
SET search_path = game, core, public;

/* §1 — register the matches DUBID needs confirmed */
CREATE OR REPLACE FUNCTION game.witness_register()
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = game, core, public AS $$
BEGIN
  RETURN (SELECT shared.watch_results('dubid', COALESCE(jsonb_agg(jsonb_build_object(
           'ref', r.external_id, 'home', h.name_en, 'away', a.name_en, 'kickoff', m.kickoff_at)), '[]'::jsonb))
    FROM core.weekly_matches m
    JOIN core.external_refs r ON r.provider = 'scores365' AND r.entity_type = 'match' AND r.entity_id = m.id
    JOIN core.teams h ON h.id = m.home_team_id
    JOIN core.teams a ON a.id = m.away_team_id
   WHERE m.kickoff_at BETWEEN now() - INTERVAL '72 hours' AND now() + INTERVAL '6 hours'
     AND m.status <> 'postponed');
END $$;

/* §2 — a confirmed result wins over a stored one */
CREATE OR REPLACE FUNCTION game.apply_confirmed_results()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = game, core, public AS $$
DECLARE r RECORD; v_done JSONB := '[]'::jsonb;
BEGIN
  IF NOT game.can_write_data() THEN RAISE EXCEPTION 'SYSTEM_OR_ADMIN_REQUIRED'; END IF;
  FOR r IN
    SELECT m.id, g.id AS gw_id, g.code, g.status AS gw_status, m.status, m.home_goals, m.away_goals,
           c.hg, c.ag, c.sources
      FROM shared.v_confirmed_results c
      JOIN core.external_refs x ON x.provider = 'scores365' AND x.entity_type = 'match' AND x.external_id = c.ref
      JOIN core.weekly_matches m ON m.id = x.entity_id
      JOIN game.gameweeks g ON g.id = m.gameweek_id
     WHERE c.confirmed AND g.status <> 'archived'
       AND m.status IN ('scheduled','live','finished')
       AND (m.status <> 'finished' OR m.home_goals IS DISTINCT FROM c.hg OR m.away_goals IS DISTINCT FROM c.ag)
  LOOP
    UPDATE core.weekly_matches SET status = 'finished', home_goals = r.hg, away_goals = r.ag WHERE id = r.id;
    UPDATE core.player_match_stats s
       SET clean_sheet = (s.goals_conceded = 0 AND s.minutes > 0), updated_at = now()
     WHERE s.match_id = r.id AND s.clean_sheet IS DISTINCT FROM (s.goals_conceded = 0 AND s.minutes > 0);
    INSERT INTO game.audit_logs (actor, action, entity, entity_id, old_value, new_value)
    VALUES ('system:witness', 'result_corrected', 'match', r.id::TEXT,
            jsonb_build_object('gw', r.code, 'status', r.status, 'score', jsonb_build_array(r.home_goals, r.away_goals)),
            jsonb_build_object('gw', r.code, 'status', 'finished', 'score', jsonb_build_array(r.hg, r.ag), 'sources', r.sources));
    v_done := v_done || jsonb_build_object('gw', r.code, 'published', r.gw_status = 'published', 'match', r.id, 'score', r.hg || '-' || r.ag);
  END LOOP;

  /* a source's own quarrel (score against its events) stops blocking once the score is confirmed for 24 hours */
  UPDATE game.ingest_alerts a SET cleared_at = now(), cleared_by = 'auto:confirmed_by_sources'
   WHERE a.cleared_at IS NULL AND a.kind = 'source_disagreement' AND a.severity = 'block'
     AND EXISTS (SELECT 1 FROM shared.v_confirmed_results c
                  WHERE c.confirmed AND c.ref = a.detail->>'match' AND c.kickoff < now() - INTERVAL '24 hours');
  RETURN v_done;
END $$;

/* §3 — finished matches whose team sheet never arrived, and where FIFA can be asked for it */
CREATE OR REPLACE FUNCTION game.lineup_gaps()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = game, core, public AS $$
BEGIN
  RETURN (SELECT COALESCE(jsonb_agg(q), '[]'::jsonb) FROM (
    SELECT l.code AS league, g.number AS round, v.their_ref AS "fifaRef", m.kickoff_at AS kickoff,
           m.home_goals AS hg, m.away_goals AS ag, h.name_en AS home, h.name_he AS "homeHe",
           a.name_en AS away, a.name_he AS "awayHe"
      FROM core.weekly_matches m
      JOIN game.gameweeks g ON g.id = m.gameweek_id AND g.status IN ('open','locked','live','scoring')
      JOIN core.leagues l ON l.id = g.league_id
      JOIN core.teams h ON h.id = m.home_team_id
      JOIN core.teams a ON a.id = m.away_team_id
      JOIN core.external_refs x ON x.provider = 'scores365' AND x.entity_type = 'match' AND x.entity_id = m.id
      JOIN core.result_votes v ON v.ref = x.external_id AND v.source = 'fifa' AND v.final
     WHERE m.status = 'finished' AND m.kickoff_at < now() - INTERVAL '4 hours'
       AND (SELECT count(*) FROM core.player_match_stats s WHERE s.match_id = m.id AND s.minutes > 0) < 22
       AND NOT EXISTS (SELECT 1 FROM core.external_refs f
                        WHERE f.provider = 'fifa' AND f.entity_type = 'match' AND f.entity_id = m.id)
     ORDER BY m.kickoff_at LIMIT 6) q);
END $$;

/* §4 — a published round whose data moved is re-scored once it has been still for 20 minutes */
CREATE OR REPLACE FUNCTION game.rescore_moved_rounds()
RETURNS INT LANGUAGE plpgsql SECURITY DEFINER SET search_path = game, core, public AS $$
DECLARE r RECORD; v_fp TEXT; v_n INT := 0;
BEGIN
  FOR r IN
    SELECT g.id, g.code, f.published_fingerprint
      FROM game.gameweeks g JOIN game.gameweek_fingerprints f ON f.gameweek_id = g.id
     WHERE g.status = 'published' AND f.published_fingerprint IS NOT NULL
       AND g.published_at > now() - INTERVAL '10 days'
       AND NOT EXISTS (SELECT 1 FROM game.rescore_log l WHERE l.gw_code = g.code AND l.requested_at > now() - INTERVAL '20 minutes')
  LOOP
    v_fp := game.gameweek_fingerprint(r.code);
    CONTINUE WHEN v_fp = r.published_fingerprint;
    UPDATE game.gameweek_fingerprints SET fingerprint = v_fp, since = CASE WHEN fingerprint = v_fp THEN since ELSE now() END,
           checked_at = now() WHERE gameweek_id = r.id;
    CONTINUE WHEN (SELECT since FROM game.gameweek_fingerprints WHERE gameweek_id = r.id) > now() - INTERVAL '20 minutes';
    PERFORM game.request_rescore(r.code);
    UPDATE game.gameweek_fingerprints SET published_fingerprint = v_fp WHERE gameweek_id = r.id;
    UPDATE game.ingest_alerts SET cleared_at = now(), cleared_by = 'auto:rescored'
     WHERE gw_code = r.code AND kind = 'changed_after_publish' AND cleared_at IS NULL;
    v_n := v_n + 1;
  END LOOP;
  RETURN v_n;
END $$;

/* §5 — the tick: register, correct, and only when something is due, one call out */
CREATE OR REPLACE FUNCTION game.witness_tick()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = game, core, public AS $$
DECLARE v_url TEXT; v_token TEXT; v_req BIGINT; v_due INT; v_gaps INT; v_fix JSONB; v_re INT; g RECORD;
BEGIN
  /* pg_cron declares itself (db/26); nobody else may execute this function */
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
  PERFORM game.witness_register();
  v_fix := game.apply_confirmed_results();
  v_re  := game.rescore_moved_rounds();
  SELECT count(*) INTO v_due FROM shared.witness_due(60);
  v_gaps := jsonb_array_length(game.lineup_gaps());
  SELECT function_url, token INTO v_url, v_token FROM game.ingest_secrets WHERE id;
  /* the ordinary ingest never returns to a published round: bring the full team sheets of a corrected one again */
  FOR g IN SELECT DISTINCT gw.league_id, gw.number FROM jsonb_array_elements(v_fix) x
             JOIN game.gameweeks gw ON gw.code = x->>'gw' WHERE (x->>'published')::boolean AND v_url IS NOT NULL LOOP
    PERFORM net.http_post(url := v_url,
              headers := jsonb_build_object('content-type', 'application/json', 'x-ingest-token', v_token),
              body := game.ingest_request_body(g.league_id, 'sweep', g.number::INT), timeout_milliseconds := 55000);
  END LOOP;
  IF v_due + v_gaps > 0 THEN
    IF v_url IS NOT NULL THEN
      SELECT net.http_post(url := v_url,
               headers := jsonb_build_object('content-type', 'application/json', 'x-ingest-token', v_token),
               body := jsonb_build_object('phase', 'witness'), timeout_milliseconds := 55000) INTO v_req;
    END IF;
  END IF;
  RETURN jsonb_build_object('due', v_due, 'gaps', v_gaps, 'corrected', v_fix, 'rescored', v_re, 'requestId', v_req);
END $$;

REVOKE ALL ON FUNCTION game.witness_register(), game.apply_confirmed_results(), game.lineup_gaps(),
  game.rescore_moved_rounds(), game.witness_tick() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION game.apply_confirmed_results(), game.lineup_gaps() TO service_role;

/* §6 — admin: what the sources said, for the last matches */
CREATE OR REPLACE FUNCTION game.admin_result_votes()
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = game, core, public AS $$
BEGIN
  IF NOT game.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  RETURN (SELECT COALESCE(jsonb_agg(q ORDER BY q.kickoff DESC), '[]'::jsonb) FROM (
    SELECT w.kickoff, w.home, w.away, w.checks, c.hg, c.ag, COALESCE(c.votes, 0) AS votes, COALESCE(c.confirmed, FALSE) AS confirmed,
           (SELECT jsonb_object_agg(v.source, CASE WHEN v.final THEN v.hg || '-' || v.ag END) FROM core.result_votes v WHERE v.ref = w.ref) AS by_source
      FROM core.result_watch w LEFT JOIN shared.v_confirmed_results c ON c.ref = w.ref
     WHERE 'dubid' = ANY (w.apps) AND w.kickoff < now() ORDER BY w.kickoff DESC LIMIT 40) q);
END $$;
REVOKE ALL ON FUNCTION game.admin_result_votes() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION game.admin_result_votes() TO authenticated;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'dubid-witness';
    PERFORM cron.schedule('dubid-witness', '7-59/15 * * * *', 'SELECT game.witness_tick();');
  END IF;
END $cron$;
COMMIT;
