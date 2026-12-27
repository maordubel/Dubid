-- db/74: the price follows the season line, the same man is not created twice, the machine rests while a round is open
BEGIN;
DO $$
DECLARE v_l UUID; v_s UUID; v_t UUID; v_o UUID; p UUID[] := '{}'; x UUID; i INT; r JSONB; v_rows JSONB := '[]'; v_first NUMERIC;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
  INSERT INTO core.leagues (code, country_code, names) VALUES ('T54_LG', 'IL', '{"en":{"full":"T"}}') RETURNING id INTO v_l;
  INSERT INTO core.seasons (league_id, label, starts_on, ends_on, is_current) VALUES (v_l, 'T54', current_date - 90, current_date + 200, TRUE) RETURNING id INTO v_s;
  INSERT INTO core.teams (country_code, names) VALUES ('IL', '{"en":{"full":"Gimel"}}') RETURNING id INTO v_t;
  INSERT INTO game.ingest_sources (league_id, gw_prefix, competition_365, enabled) VALUES (v_l, 'zz-', 990054, TRUE);
  FOR i IN 1..21 LOOP
    INSERT INTO core.players (names, primary_position) VALUES (jsonb_build_object('en', jsonb_build_object('full', 'Forward N' || i)), 'FWD') RETURNING id INTO x;
    p := p || x;
    INSERT INTO core.squads (season_id, team_id, player_id, position, fantasy_price, tier, valid_from, price_locked)
    VALUES (v_s, v_t, x, 'FWD', CASE WHEN i = 21 THEN 5 ELSE 3 END, 3, current_date - 30, i = 2);
    INSERT INTO core.external_refs (provider, entity_type, external_id, entity_id) VALUES ('scores365_athlete', 'player', 't54-' || i, x);
    -- N1 scored most … N20 least; N21 a five-star name without a minute
    v_rows := v_rows || jsonb_build_object('athlete', 't54-' || i, 'apps', CASE WHEN i = 21 THEN 0 ELSE 15 END, 'teamGames', 15, 'minutes', CASE WHEN i < 21 THEN 1200 END,
      'goals', GREATEST(20 - i, 0), 'assists', 0, 'yellow', 0, 'red', 0, 'cleanSheets', NULL, 'rating', 7);
  END LOOP;
  -- one more, whom the provider has no line for
  INSERT INTO core.players (names, primary_position) VALUES ('{"en":{"full":"Unknown Line"}}', 'FWD') RETURNING id INTO x;
  INSERT INTO core.squads (season_id, team_id, player_id, position, fantasy_price, tier, valid_from) VALUES (v_s, v_t, x, 'FWD', 4, 2, current_date - 30);

  r := game.season_stats_targets('T54_LG');
  ASSERT (r->>'competition')::INT = 990054 AND jsonb_array_length(r->'athletes') = 21, 'targets: ' || r::TEXT;
  ASSERT (game.reprice_from_stats('T54_LG', FALSE)->>'ok')::BOOLEAN = FALSE, 'no season lines → no prices';
  ASSERT (game.season_stats_apply('T54_LG', v_rows)->>'rows')::INT = 21, 'rows';

  r := game.reprice_from_stats('T54_LG', TRUE);
  ASSERT (SELECT count(*) FROM core.squads WHERE season_id = v_s AND value_source = 'stats') = 0, 'a dry run writes nothing';
  r := game.reprice_from_stats('T54_LG', FALSE);
  ASSERT (SELECT fantasy_price FROM core.squads WHERE player_id = p[1]) = 5, 'the top scorer is the dearest';
  ASSERT (SELECT tier FROM core.squads WHERE player_id = p[1]) = 1, 'the tier says the same';
  ASSERT (SELECT fantasy_price FROM core.squads WHERE player_id = p[2]) = 3, 'a locked price does not move';
  ASSERT (SELECT fantasy_price FROM core.squads WHERE player_id = p[20]) = 1, 'the least productive is the cheapest';
  ASSERT (SELECT fantasy_price FROM core.squads WHERE player_id = p[21]) = 2, 'a name without a minute is a gamble, not a star';
  ASSERT (SELECT fantasy_price FROM core.squads WHERE player_id = x) = 4, 'no line is unknown, not zero';
  ASSERT (SELECT bool_and(fantasy_price BETWEEN 1 AND 5) FROM core.squads WHERE season_id = v_s), 'whole prices 1 to 5';
  -- the reputation is kept from before the first pricing, so a second run changes nothing
  PERFORM game.season_stats_apply('T54_LG', v_rows);
  ASSERT (SELECT start_price FROM game.player_season_stats WHERE player_id = p[1]) = 3, 'reputation stays';
  ASSERT (game.reprice_from_stats('T54_LG', FALSE)->>'changed')::INT = 0, 'the same statistics, the same prices';

  ASSERT game.name_words('Taha Abdi Ali') @> game.name_words('Taha Ali'), 'words of a name';

  -- the weekly machine: switch, open round
  UPDATE game.ingest_config SET squads_auto = FALSE WHERE id;
  ASSERT game.squads_tick() ? 'off', 'kill switch';
  UPDATE game.ingest_config SET squads_auto = TRUE, enabled = TRUE WHERE id;
  UPDATE game.ingest_sources SET enabled = FALSE WHERE league_id <> v_l;
  INSERT INTO game.gameweeks (season_id, league_id, number, code, lock_at, status) VALUES (v_s, v_l, 1, 't54-1', now() + INTERVAL '1 day', 'open');
  ASSERT (game.squads_tick()->>'due')::INT = 0, 'an open round is not touched';
  UPDATE game.gameweeks SET status = 'live' WHERE code = 't54-1';
  INSERT INTO game.squads_auto (league_code, step, step_at) VALUES ('T54_LG', 'stats', now() - INTERVAL '1 minute')
  ON CONFLICT (league_code) DO UPDATE SET step = 'stats', step_at = now() - INTERVAL '1 minute';
  r := game.squads_tick();
  ASSERT r->>'step' = 'stats' AND (r #>> '{result,ok}')::BOOLEAN, 'prices close the week: ' || r::TEXT;
  ASSERT (game.squads_tick()->>'due')::INT = 0, 'once a week';
  ASSERT NOT has_function_privilege('anon', 'game.admin_squads_auto(boolean)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'game.reprice_from_stats(text,boolean)', 'EXECUTE')
     AND NOT has_function_privilege('authenticated', 'game.season_stats_apply(text,jsonb)', 'EXECUTE'), 'grants';
END $$;
ROLLBACK;
