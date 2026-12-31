-- db/76: the star, the wall, the same numbers in the app, and a half-time sheet never passes for a match
BEGIN;
DO $$
DECLARE v_l UUID; v_s UUID; h UUID; a UUID; v_g UUID; v_m UUID; x UUID; first_p UUID; i INT; t UUID; f1 TEXT; f2 TEXT; r JSONB;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
  INSERT INTO core.leagues (code, country_code, names) VALUES ('T55_LG', 'IL', '{"en":{"full":"T"}}') RETURNING id INTO v_l;
  INSERT INTO core.seasons (league_id, label, starts_on, ends_on, is_current) VALUES (v_l, 'T55', current_date - 90, current_date + 200, TRUE) RETURNING id INTO v_s;
  INSERT INTO core.teams (country_code, names) VALUES ('IL', '{"en":{"full":"Home55"}}') RETURNING id INTO h;
  INSERT INTO core.teams (country_code, names) VALUES ('IL', '{"en":{"full":"Away55"}}') RETURNING id INTO a;
  INSERT INTO game.gameweeks (season_id, league_id, number, code, lock_at, status)
  VALUES (v_s, v_l, 1, 't55-1', now() - INTERVAL '5 hours', 'scoring') RETURNING id INTO v_g;
  INSERT INTO core.weekly_matches (gameweek_id, home_team_id, away_team_id, kickoff_at, status, home_goals, away_goals)
  VALUES (v_g, h, a, now() - INTERVAL '4 hours', 'finished', 1, 0) RETURNING id INTO v_m;
  FOR i IN 1..22 LOOP
    t := CASE WHEN i <= 11 THEN h ELSE a END;
    INSERT INTO core.players (names, primary_position) VALUES (jsonb_build_object('en', jsonb_build_object('full', 'S55 ' || i)), 'DEF') RETURNING id INTO x;
    IF i = 1 THEN first_p := x; END IF;
    INSERT INTO core.external_refs (provider, entity_type, external_id, entity_id) VALUES ('dubid', 'player', 't55-' || i, x) ON CONFLICT DO NOTHING;
    INSERT INTO core.player_match_stats (match_id, player_id, team_id, minutes, started, extra)
    VALUES (v_m, x, t, 45, TRUE, jsonb_build_object('providerRating', CASE WHEN i IN (1, 2) THEN 8.4 ELSE 6.5 END, 'blocks', 3, 'clearances', 7));
  END LOOP;

  -- a half-time sheet: blocks the publication and is asked for again
  ASSERT game.match_sheet_partial(v_m), '45 minutes each is half a match';
  ASSERT game.ingest_check_match_coverage('t55-1') = 1, 'publication is held';
  ASSERT EXISTS (SELECT 1 FROM game.gameweek_needs_backfill() b WHERE b.code = 't55-1'), 'and the round is read again';

  UPDATE core.player_match_stats SET minutes = 90 WHERE match_id = v_m;
  ASSERT NOT game.match_sheet_partial(v_m), 'a full sheet';
  ASSERT game.ingest_check_match_coverage('t55-1') = 0, 'and the way is clear';
  ASSERT NOT EXISTS (SELECT 1 FROM game.gameweek_needs_backfill() b WHERE b.code = 't55-1'), 'nothing left to read';

  -- the star: the top rating, shared when equal, only after full time
  ASSERT (SELECT count(*) FROM game.gameweek_player_stats(v_g) s WHERE s.actions ? 'star') = 2, 'equal ratings share the star';
  ASSERT (SELECT (s.actions->>'blocks')::INT FROM game.gameweek_player_stats(v_g) s WHERE s.player_id = first_p) = 3, 'blocks arrive';
  UPDATE core.weekly_matches SET status = 'live' WHERE id = v_m;
  ASSERT NOT EXISTS (SELECT 1 FROM game.gameweek_player_stats(v_g) s WHERE s.actions ? 'star'), 'no star before full time';
  UPDATE core.weekly_matches SET status = 'finished' WHERE id = v_m;

  -- the fingerprint moves when a scored number moves, and only then
  f1 := game.gameweek_fingerprint('t55-1');
  UPDATE core.player_match_stats SET extra = extra || '{"touches": 50}' WHERE player_id = first_p;
  ASSERT game.gameweek_fingerprint('t55-1') = f1, 'touches are not scored';
  UPDATE core.player_match_stats SET extra = extra || '{"blocks": 4}' WHERE player_id = first_p;
  f2 := game.gameweek_fingerprint('t55-1');
  ASSERT f2 <> f1, 'blocks are';
  UPDATE core.player_match_stats SET extra = extra || '{"providerRating": 9}' WHERE player_id = first_p;
  ASSERT game.gameweek_fingerprint('t55-1') <> f2, 'so is the star';

  -- a published round: read again only when its sheet is partial
  UPDATE game.gameweeks SET status = 'published', published_at = now() WHERE id = v_g;
  ASSERT NOT EXISTS (SELECT 1 FROM game.gameweek_needs_backfill() b WHERE b.code = 't55-1'), 'published and whole';
  UPDATE core.player_match_stats SET minutes = 45 WHERE match_id = v_m;
  ASSERT EXISTS (SELECT 1 FROM game.gameweek_needs_backfill() b WHERE b.code = 't55-1'), 'published and partial';
  UPDATE game.gameweeks SET published_at = now() - INTERVAL '11 days' WHERE id = v_g;
  ASSERT NOT EXISTS (SELECT 1 FROM game.gameweek_needs_backfill() b WHERE b.code = 't55-1'), 'too old to touch by itself';

  -- the app reads what the server scores
  ASSERT position('''actions''' IN pg_get_functiondef('game.results(text)'::regprocedure)) > 0, 'results() carries actions';
  r := game.results('t55-1');
  ASSERT r ? 'performances', 'results answers';
  ASSERT NOT has_function_privilege('anon', 'game.match_sheet_partial(uuid)', 'EXECUTE'), 'internal';
END $$;
ROLLBACK;
