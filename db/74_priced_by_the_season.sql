-- =====================================================================
-- DUBID · db/74_priced_by_the_season.sql — squads that follow the clubs, prices that follow the season
-- ---------------------------------------------------------------------
-- §1 squad_sync_plan: the same man under another spelling is linked, not created twice; a player who
--    played this month is never marked as gone.
-- §2 game.player_season_stats: one row per player and season (fixed size, refreshed in place), read by
--    the edge function dubid-season-stats from the provider's season line.
-- §3 game.reprice_from_stats: a price from 1 to 5 by what the player did, inside his league and position.
-- §4 game.squads_tick: once a week per league, at night, only when no round is open. Kill switch:
--    game.ingest_config.squads_auto (admin → leagues).
-- A lineup keeps the price it was submitted with. Idempotent.
-- =====================================================================
BEGIN;

/* §1 ------------------------------------------------------------------ */
CREATE OR REPLACE FUNCTION game.name_words(p TEXT) RETURNS TEXT[]
LANGUAGE sql STABLE SET search_path = public AS $$
  SELECT COALESCE(array_agg(DISTINCT w), '{}') FROM regexp_split_to_table(
    lower(public.unaccent(replace(replace(COALESCE(CASE WHEN core.usable_en(p) THEN p END, ''), 'ø', 'o'), 'ł', 'l'))), '[^a-z]+') w
   WHERE length(w) >= 3
$$;
REVOKE ALL ON FUNCTION game.name_words(TEXT) FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION game.squad_sync_plan(p_league TEXT, p_min_athletes INT DEFAULT 100)
RETURNS JSONB
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = game, core, public
AS $$
DECLARE
  v_run BIGINT; v_season UUID; v_pending INT; v_prov INT; v_sum JSONB;
BEGIN
  IF to_regclass('net._http_response') IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'pg_net missing'); END IF;
  SELECT se.id INTO v_season FROM core.seasons se JOIN core.leagues l ON l.id = se.league_id
   WHERE l.code = p_league AND se.is_current;
  IF v_season IS NULL THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'no current season'); END IF;

  SELECT count(*) FILTER (WHERE h.id IS NULL OR h.status_code IS DISTINCT FROM 200) INTO v_pending
    FROM game.name_fetch_requests q LEFT JOIN net._http_response h ON h.id = q.request_id
   WHERE q.league_code = p_league;
  IF v_pending > 0 THEN
    RETURN jsonb_build_object('ok', FALSE, 'reason', 'provider responses missing — run names_fetch and wait', 'pending', v_pending);
  END IF;

  DROP TABLE IF EXISTS _prov, _ours, _link, _it, _mem;
  -- סגלי הספק (עברית+אנגלית לאותו אתלט)
  CREATE TEMP TABLE _prov ON COMMIT DROP AS
  WITH resp AS (
    SELECT q.team_id, q.lang, a
      FROM game.name_fetch_requests q
      JOIN net._http_response h ON h.id = q.request_id AND h.status_code = 200
      CROSS JOIN LATERAL jsonb_array_elements(COALESCE((h.content::jsonb) #> '{squads,0,athletes}', '[]'::jsonb)) a
     WHERE q.league_code = p_league)
  SELECT DISTINCT ON (en.a->>'id')
         he.team_id, en.a->>'id' AS aid, he.a->>'name' AS he, en.a->>'name' AS en,
         NULLIF(NULLIF((en.a->>'jerseyNum')::INT, -1), 0) AS shirt,
         CASE en.a #>> '{position,name}' WHEN 'Goalkeeper' THEN 'GK' WHEN 'Defender' THEN 'DEF'
              WHEN 'Midfielder' THEN 'MID' WHEN 'Attacker' THEN 'FWD' END AS pos
    FROM resp he JOIN resp en ON en.team_id = he.team_id AND en.lang = 1 AND en.a->>'id' = he.a->>'id'
   WHERE he.lang = 2 AND en.a #>> '{position,name}' IN ('Goalkeeper','Defender','Midfielder','Attacker')
   ORDER BY en.a->>'id';
  SELECT count(*) INTO v_prov FROM _prov;
  IF v_prov < p_min_athletes THEN RETURN jsonb_build_object('ok', FALSE, 'reason', 'provider squads look incomplete', 'athletes', v_prov); END IF;

  -- הסגל שלנו
  CREATE TEMP TABLE _ours ON COMMIT DROP AS
  SELECT s.id AS sq_id, s.player_id, s.team_id, s.shirt_number, s.position::TEXT AS pos,
         pl.name_he, pl.name_en
    FROM core.squads s JOIN core.players pl ON pl.id = s.player_id
   WHERE s.season_id = v_season AND s.valid_to IS NULL;

  CREATE TEMP TABLE _link (player_id UUID PRIMARY KEY, aid TEXT UNIQUE, how TEXT) ON COMMIT DROP;

  -- a. קישור קודם
  INSERT INTO _link
  SELECT DISTINCT ON (x.entity_id) x.entity_id, x.external_id, 'prior'
    FROM core.external_refs x
   WHERE x.provider = 'scores365_athlete' AND x.entity_type = 'player'
     AND x.entity_id IN (SELECT player_id FROM _ours) AND x.external_id IN (SELECT aid FROM _prov)
  ON CONFLICT DO NOTHING;

  -- b. שם זהה, ייחודי בשני הצדדים, בכל הליגה
  WITH o AS (SELECT DISTINCT player_id, core.key_en(name_en) ken, core.key_he(name_he) khe, core.key_he_tokens(name_he) ktk
               FROM _ours WHERE player_id NOT IN (SELECT player_id FROM _link)),
       p AS (SELECT aid, core.key_en(en) ken, core.key_he(he) khe, core.key_he_tokens(he) ktk
               FROM _prov WHERE aid NOT IN (SELECT aid FROM _link)),
       c AS (SELECT DISTINCT o.player_id, p.aid FROM o JOIN p
               ON (o.ken IS NOT NULL AND o.ken = p.ken) OR (o.khe IS NOT NULL AND o.khe = p.khe)
               OR (o.ktk IS NOT NULL AND o.ktk = p.ktk)),
       u AS (SELECT c.* FROM c
              WHERE (SELECT count(*) FROM c c2 WHERE c2.player_id = c.player_id) = 1
                AND (SELECT count(*) FROM c c3 WHERE c3.aid = c.aid) = 1)
  INSERT INTO _link SELECT player_id, aid, 'name' FROM u ON CONFLICT DO NOTHING;

  -- c. באותה קבוצה: דמיון, עם פער; או חולצה+עמדה
  WITH o AS (SELECT * FROM _ours WHERE player_id NOT IN (SELECT player_id FROM _link)),
       p AS (SELECT * FROM _prov WHERE aid NOT IN (SELECT aid FROM _link)),
       sc AS (SELECT o.player_id, p.aid,
                     similarity(COALESCE(o.name_he, ''), COALESCE(p.he, '')) AS sim,
                     (o.shirt_number IS NOT NULL AND o.shirt_number = p.shirt AND o.pos = p.pos) AS shirt_pos
                FROM o JOIN p ON p.team_id = o.team_id),
       r AS (SELECT sc.*,
                    row_number() OVER (PARTITION BY player_id ORDER BY sim DESC) AS rp,
                    lead(sim) OVER (PARTITION BY player_id ORDER BY sim DESC) AS next_p,
                    row_number() OVER (PARTITION BY aid ORDER BY sim DESC) AS ra,
                    lead(sim) OVER (PARTITION BY aid ORDER BY sim DESC) AS next_a,
                    count(*) FILTER (WHERE shirt_pos) OVER (PARTITION BY player_id) AS sp_p,
                    count(*) FILTER (WHERE shirt_pos) OVER (PARTITION BY aid) AS sp_a
               FROM sc),
       ok AS (SELECT player_id, aid FROM r
               WHERE (rp = 1 AND ra = 1 AND sim >= 0.5 AND sim - COALESCE(next_p, 0) >= 0.1 AND sim - COALESCE(next_a, 0) >= 0.1)
                  -- ★ אותה קבוצה+חולצה+עמדה, והזוג היחיד כזה בשני הצדדים ("סמואל סילבה" = "Samu")
                  OR (shirt_pos AND sp_p = 1 AND sp_a = 1))
  INSERT INTO _link SELECT DISTINCT ON (player_id) player_id, aid, 'similar' FROM ok ON CONFLICT DO NOTHING;

  -- מיפויי קליטה (member id → athleteId) מתוך משחקי הספק שנקלטו
  CREATE TEMP TABLE _mem ON COMMIT DROP AS
  SELECT DISTINCT ON (m->>'id') m->>'id' AS mid, m->>'athleteId' AS aid, m->>'name' AS nm
    FROM (SELECT DISTINCT ON (r.external_id) r.payload FROM core.ingest_raw r
           WHERE r.kind = 'game' AND r.source = 'scores365'
             AND (r.payload #>> '{game,homeCompetitor,id}' IN (SELECT team_ext FROM game.name_fetch_requests WHERE league_code = p_league)
               OR r.payload #>> '{game,awayCompetitor,id}' IN (SELECT team_ext FROM game.name_fetch_requests WHERE league_code = p_league))
           ORDER BY r.external_id, r.fetched_at DESC) g
    CROSS JOIN LATERAL jsonb_array_elements(COALESCE(g.payload #> '{game,members}', '[]'::jsonb)) m
   WHERE m ? 'athleteId'
   ORDER BY m->>'id';

  -- d. ★ db/74: הקליטה כבר חיברה את האתלט הזה לשחקן שלנו באותה קבוצה, ובשני השמות מילה משותפת
  --    (Elias Allan = Allan). בלי זה התכנון היה יוצר אותו אדם פעם שנייה.
  INSERT INTO _link
  SELECT DISTINCT ON (o.player_id) o.player_id, p.aid, 'feed'
    FROM _mem m
    JOIN core.external_refs x ON x.provider = 'scores365' AND x.entity_type = 'player' AND x.external_id = m.mid
    JOIN _ours o ON o.player_id = x.entity_id AND o.player_id NOT IN (SELECT player_id FROM _link)
    JOIN _prov p ON p.aid = m.aid AND p.team_id = o.team_id AND p.aid NOT IN (SELECT aid FROM _link)
   WHERE game.name_words(o.name_en) && game.name_words(p.en) OR similarity(COALESCE(o.name_he, ''), COALESCE(p.he, '')) >= 0.3
   ORDER BY o.player_id, similarity(COALESCE(o.name_en, ''), p.en) DESC
  ON CONFLICT DO NOTHING;

  -- e. ★ db/74: אותה קבוצה ואותה עמדה, ושם אחד מוכל בשני (Taha Ali = Taha Abdi Ali) או כמעט זהה, ייחודי בשני הצדדים
  WITH o AS (SELECT DISTINCT player_id, team_id, pos, name_en, game.name_words(name_en) w FROM _ours WHERE player_id NOT IN (SELECT player_id FROM _link)),
       p AS (SELECT aid, team_id, pos, en, game.name_words(en) w FROM _prov WHERE aid NOT IN (SELECT aid FROM _link)),
       c AS (SELECT o.player_id, p.aid, count(*) OVER (PARTITION BY o.player_id) np, count(*) OVER (PARTITION BY p.aid) na
               FROM o JOIN p ON p.team_id = o.team_id AND (p.pos = o.pos OR (p.pos IN ('MID','FWD') AND o.pos IN ('MID','FWD')))
                AND cardinality(o.w) > 0 AND cardinality(p.w) > 0 AND (o.w <@ p.w OR p.w <@ o.w OR similarity(o.name_en, p.en) >= 0.6))
  INSERT INTO _link SELECT player_id, aid, 'words' FROM c WHERE np = 1 AND na = 1 ON CONFLICT DO NOTHING;

  INSERT INTO game.squad_sync_runs (league_code, created_by) VALUES (p_league, COALESCE(auth.uid()::TEXT, 'system'))
  RETURNING id INTO v_run;

  CREATE TEMP SEQUENCE IF NOT EXISTS _seq; PERFORM setval('_seq', 1, FALSE);
  CREATE TEMP TABLE _it (LIKE game.squad_sync_items INCLUDING DEFAULTS) ON COMMIT DROP;

  -- link
  INSERT INTO _it (run_id, seq, kind, player_id, athlete_id, detail)
  SELECT v_run, nextval('_seq'), 'link', l.player_id, l.aid,
         jsonb_build_object('how', l.how, 'ours', (SELECT name_he FROM _ours WHERE player_id = l.player_id LIMIT 1),
                            'provider', p.en, 'providerHe', p.he)
    FROM _link l JOIN _prov p ON p.aid = l.aid
   WHERE NOT EXISTS (SELECT 1 FROM core.external_refs x WHERE x.provider = 'scores365_athlete' AND x.entity_type = 'player'
                      AND x.external_id = l.aid AND x.entity_id = l.player_id);

  -- transfer: אין שורה פעילה בקבוצת הספק
  INSERT INTO _it (run_id, seq, kind, player_id, athlete_id, team_from, team_to, detail)
  SELECT v_run, nextval('_seq'), 'transfer', l.player_id, l.aid,
         (SELECT o.team_id FROM _ours o WHERE o.player_id = l.player_id ORDER BY o.sq_id LIMIT 1), p.team_id,
         jsonb_build_object('name', p.en, 'shirt', p.shirt)
    FROM _link l JOIN _prov p ON p.aid = l.aid
   WHERE NOT EXISTS (SELECT 1 FROM _ours o WHERE o.player_id = l.player_id AND o.team_id = p.team_id);

  -- duplicate: שורות פעילות נוספות לאותו שחקן
  INSERT INTO _it (run_id, seq, kind, player_id, team_from, detail)
  SELECT v_run, nextval('_seq'), 'duplicate', o.player_id, o.team_id, jsonb_build_object('squadId', o.sq_id, 'position', o.pos)
    FROM _ours o
    LEFT JOIN _link l ON l.player_id = o.player_id
    LEFT JOIN _prov p ON p.aid = l.aid
   WHERE l.player_id IS NOT NULL
     AND (SELECT count(*) FROM _ours o2 WHERE o2.player_id = o.player_id) > 1
     AND o.sq_id <> (SELECT o3.sq_id FROM _ours o3 WHERE o3.player_id = o.player_id
                      ORDER BY (o3.team_id = p.team_id) DESC NULLS LAST, (o3.pos = p.pos) DESC NULLS LAST, o3.sq_id LIMIT 1)
     AND NOT EXISTS (SELECT 1 FROM _it t WHERE t.kind = 'transfer' AND t.player_id = o.player_id);

  -- shirt / name_en / position
  INSERT INTO _it (run_id, seq, kind, player_id, athlete_id, team_to, detail)
  SELECT v_run, nextval('_seq'), 'shirt', l.player_id, l.aid, p.team_id,
         jsonb_build_object('from', o.shirt_number, 'to', p.shirt)
    FROM _link l JOIN _prov p ON p.aid = l.aid JOIN _ours o ON o.player_id = l.player_id AND o.team_id = p.team_id
   WHERE o.shirt_number IS DISTINCT FROM p.shirt;
  INSERT INTO _it (run_id, seq, kind, player_id, athlete_id, detail)
  SELECT DISTINCT ON (l.player_id) v_run, nextval('_seq'), 'name_en', l.player_id, l.aid, jsonb_build_object('to', p.en)
    FROM _link l JOIN _prov p ON p.aid = l.aid JOIN _ours o ON o.player_id = l.player_id
   WHERE NOT core.usable_en(o.name_en) AND core.usable_en(p.en);
  INSERT INTO _it (run_id, seq, kind, player_id, athlete_id, detail)
  SELECT DISTINCT ON (l.player_id) v_run, nextval('_seq'), 'position', l.player_id, l.aid,
         jsonb_build_object('ours', o.pos, 'provider', p.pos, 'name', p.en)
    FROM _link l JOIN _prov p ON p.aid = l.aid JOIN _ours o ON o.player_id = l.player_id
   WHERE o.pos IS DISTINCT FROM p.pos;

  -- left: לא זוהה בסגל הספק
  INSERT INTO _it (run_id, seq, kind, player_id, team_from, detail)
  SELECT v_run, nextval('_seq'), 'left', o.player_id, o.team_id, jsonb_build_object('squadId', o.sq_id, 'name', o.name_he)
    FROM _ours o WHERE o.player_id NOT IN (SELECT player_id FROM _link)
     -- ★ db/74: שיחק בקבוצה הזו בחודש האחרון = הספק השמיט אותו מהרשימה, לא "עזב"
     AND NOT EXISTS (SELECT 1 FROM core.player_match_stats ms JOIN core.weekly_matches wm ON wm.id = ms.match_id
                      WHERE ms.player_id = o.player_id AND ms.team_id = o.team_id AND ms.minutes > 0
                        AND wm.kickoff_at > now() - INTERVAL '30 days');

  -- new: בסגל הספק ולא אצלנו
  INSERT INTO _it (run_id, seq, kind, athlete_id, team_to, detail)
  SELECT v_run, nextval('_seq'), 'new', p.aid, p.team_id,
         jsonb_build_object('he', p.he, 'en', p.en, 'shirt', p.shirt, 'position', p.pos)
    FROM _prov p WHERE p.aid NOT IN (SELECT aid FROM _link);

  -- ref_fix: הקליטה מצביעה על שחקן אחר מזה שזוהה לאותו אתלט
  INSERT INTO _it (run_id, seq, kind, player_id, athlete_id, detail)
  SELECT v_run, nextval('_seq'), 'ref_fix', l.player_id, m.aid,
         jsonb_build_object('member', x.external_id, 'wrongPlayer', x.entity_id,
                            'wrongName', (SELECT COALESCE(NULLIF(name_en,'TBD'), name_he) FROM core.players WHERE id = x.entity_id),
                            'rightName', (SELECT en FROM _prov WHERE aid = m.aid))
    FROM core.external_refs x
    JOIN _mem m ON m.mid = x.external_id
    JOIN _link l ON l.aid = m.aid
   WHERE x.provider = 'scores365' AND x.entity_type = 'player' AND x.entity_id <> l.player_id;

  -- ref_drop: הקליטה מצביעה על שחקן שלנו שזוהה לאתלט אחר, ולאתלט של ה-member אין שחקן
  INSERT INTO _it (run_id, seq, kind, player_id, athlete_id, detail)
  SELECT v_run, nextval('_seq'), 'ref_drop', x.entity_id, m.aid,
         jsonb_build_object('member', x.external_id, 'memberName', m.nm,
                            'wrongName', (SELECT COALESCE(NULLIF(name_en,'TBD'), name_he) FROM core.players WHERE id = x.entity_id))
    FROM core.external_refs x
    JOIN _mem m ON m.mid = x.external_id
    JOIN _link mine ON mine.player_id = x.entity_id AND mine.aid <> m.aid
   WHERE x.provider = 'scores365' AND x.entity_type = 'player'
     AND m.aid NOT IN (SELECT aid FROM _link)
     AND NOT EXISTS (SELECT 1 FROM _it t WHERE t.kind = 'new' AND t.athlete_id = m.aid);

  -- ref ל-new: יקושר באפליקציה אחרי יצירת השחקן (מסומן כאן)
  INSERT INTO _it (run_id, seq, kind, player_id, athlete_id, detail)
  SELECT v_run, nextval('_seq'), 'ref_fix', NULL, m.aid,
         jsonb_build_object('member', x.external_id, 'wrongPlayer', x.entity_id, 'toNew', TRUE,
                            'wrongName', (SELECT COALESCE(NULLIF(name_en,'TBD'), name_he) FROM core.players WHERE id = x.entity_id),
                            'rightName', (SELECT en FROM _prov WHERE aid = m.aid))
    FROM core.external_refs x
    JOIN _mem m ON m.mid = x.external_id
   WHERE x.provider = 'scores365' AND x.entity_type = 'player'
     AND EXISTS (SELECT 1 FROM _it t WHERE t.kind = 'new' AND t.athlete_id = m.aid);

  INSERT INTO game.squad_sync_items SELECT * FROM _it;

  SELECT jsonb_build_object(
    'ok', TRUE, 'runId', v_run, 'league', p_league,
    'ours', (SELECT count(DISTINCT player_id) FROM _ours), 'provider', v_prov,
    'matched', (SELECT count(*) FROM _link),
    'byHow', (SELECT jsonb_object_agg(how, n) FROM (SELECT how, count(*) n FROM _link GROUP BY 1) z),
    'items', (SELECT jsonb_object_agg(kind, n) FROM (SELECT kind, count(*) n FROM _it GROUP BY 1) z))
  INTO v_sum;
  UPDATE game.squad_sync_runs SET summary = v_sum WHERE id = v_run;
  RETURN v_sum;
END;
$$;
REVOKE ALL ON FUNCTION game.squad_sync_plan(TEXT, INT) FROM PUBLIC, anon, authenticated;

/* §2 ------------------------------------------------------------------ */
CREATE TABLE IF NOT EXISTS game.player_season_stats (
  season_id    UUID NOT NULL REFERENCES core.seasons(id) ON DELETE CASCADE,
  player_id    UUID NOT NULL REFERENCES core.players(id) ON DELETE CASCADE,
  apps         SMALLINT NOT NULL,
  team_games   SMALLINT NOT NULL CHECK (team_games > 0),
  minutes      SMALLINT,
  goals        SMALLINT NOT NULL DEFAULT 0,
  assists      SMALLINT NOT NULL DEFAULT 0,
  yellow       SMALLINT NOT NULL DEFAULT 0,
  red          SMALLINT NOT NULL DEFAULT 0,
  clean_sheets SMALLINT,
  rating       NUMERIC(3,1),
  start_price  NUMERIC,          -- the price before the first statistical pricing: the reputation
  as_of        TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (season_id, player_id)
);
ALTER TABLE game.player_season_stats ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON game.player_season_stats FROM PUBLIC, anon, authenticated;

CREATE TABLE IF NOT EXISTS game.squads_auto (
  league_code TEXT PRIMARY KEY,
  step        TEXT NOT NULL DEFAULT 'idle' CHECK (step IN ('idle','fetched','stats')),
  step_at     TIMESTAMPTZ NOT NULL DEFAULT now(),
  done_at     TIMESTAMPTZ,
  note        JSONB NOT NULL DEFAULT '{}'
);
ALTER TABLE game.squads_auto ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON game.squads_auto FROM PUBLIC, anon, authenticated;
ALTER TABLE game.ingest_config ADD COLUMN IF NOT EXISTS squads_auto BOOLEAN NOT NULL DEFAULT TRUE;

CREATE OR REPLACE FUNCTION game.season_stats_targets(p_league TEXT)
RETURNS JSONB LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path = game, core, public AS $$
BEGIN
  IF NOT game.can_write_data() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  RETURN (SELECT jsonb_build_object(
      'competition', (SELECT i.competition_365 FROM game.ingest_sources i WHERE i.league_id = l.id),
      'athletes', COALESCE((SELECT jsonb_agg(DISTINCT x.external_id) FROM core.squads s
         JOIN core.external_refs x ON x.provider = 'scores365_athlete' AND x.entity_type = 'player' AND x.entity_id = s.player_id
        WHERE s.season_id = se.id AND s.valid_to IS NULL), '[]'::jsonb))
    FROM core.leagues l JOIN core.seasons se ON se.league_id = l.id AND se.is_current WHERE l.code = p_league);
END $$;

CREATE OR REPLACE FUNCTION game.season_stats_apply(p_league TEXT, p_rows JSONB)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = game, core, public AS $$
DECLARE v_season UUID; n INT;
BEGIN
  IF NOT game.can_write_data() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT se.id INTO v_season FROM core.seasons se JOIN core.leagues l ON l.id = se.league_id WHERE l.code = p_league AND se.is_current;
  INSERT INTO game.player_season_stats AS t (season_id, player_id, apps, team_games, minutes, goals, assists, yellow, red, clean_sheets, rating, start_price)
  SELECT DISTINCT ON (x.entity_id) v_season, x.entity_id, r.apps, r."teamGames", r.minutes, r.goals, r.assists, r.yellow, r.red, r."cleanSheets", r.rating, s.fantasy_price
    FROM jsonb_to_recordset(p_rows) AS r(athlete TEXT, apps INT, "teamGames" INT, minutes INT, goals INT, assists INT, yellow INT, red INT, "cleanSheets" INT, rating NUMERIC)
    JOIN core.external_refs x ON x.provider = 'scores365_athlete' AND x.entity_type = 'player' AND x.external_id = r.athlete
    JOIN core.squads s ON s.player_id = x.entity_id AND s.season_id = v_season AND s.valid_to IS NULL
   WHERE r."teamGames" > 0
   ORDER BY x.entity_id, r.apps DESC
  ON CONFLICT (season_id, player_id) DO UPDATE SET apps = EXCLUDED.apps, team_games = EXCLUDED.team_games, minutes = EXCLUDED.minutes,
     goals = EXCLUDED.goals, assists = EXCLUDED.assists, yellow = EXCLUDED.yellow, red = EXCLUDED.red,
     clean_sheets = EXCLUDED.clean_sheets, rating = EXCLUDED.rating, start_price = COALESCE(t.start_price, EXCLUDED.start_price), as_of = now();
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN jsonb_build_object('ok', TRUE, 'league', p_league, 'rows', n);
END $$;
REVOKE ALL ON FUNCTION game.season_stats_targets(TEXT), game.season_stats_apply(TEXT, JSONB) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION game.season_stats_targets(TEXT), game.season_stats_apply(TEXT, JSONB) TO service_role;

/* §3 ------------------------------------------------------------------ *
 * The index speaks DUBID's own scoring: goals by position, assists, clean sheets, cards, and half of the
 * team's result bonus for the matches he was part of.
 *   index = 0.65 × points per team match (who plays counts)
 *         + 0.25 × points per appearance  (who comes back from an injury is not forgotten)
 *         + 0.6  × (rating − 6.3), scaled by the share of matches played
 * Rank inside league and position, blended 85/15 with the reputation price. Bands: top 10% → 5,
 * next 20% → 4, next 30% → 3, next 25% → 2, the rest → 1. Not one minute this season → 1, or 2 for a
 * player whose reputation was 4 or more. No season line at all → the price stays.
 * -------------------------------------------------------------------- */
CREATE OR REPLACE FUNCTION game.stats_prices(p_league TEXT)
RETURNS TABLE (squad_id UUID, player_id UUID, team_id UUID, pos TEXT, old_price NUMERIC, new_price NUMERIC, idx NUMERIC, locked BOOLEAN)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = game, core, public AS $$
  WITH base AS (
    SELECT s.id, s.player_id, s.team_id, s.position::TEXT AS pos, s.fantasy_price, s.price_locked,
           st.apps, st.team_games, st.rating, COALESCE(st.start_price, s.fantasy_price, 2) AS rep,
           st.goals * CASE s.position::TEXT WHEN 'GK' THEN 6 WHEN 'DEF' THEN 6 WHEN 'MID' THEN 5 ELSE 4 END
           + st.assists * 3 - st.yellow - st.red * 3
           -- a clean sheet needs an hour on the pitch; for outfield players it is the team's rate over his full matches
           + 4 * CASE WHEN s.position::TEXT = 'GK' AND st.clean_sheets IS NOT NULL THEN st.clean_sheets
                      ELSE COALESCE(st.minutes / 90.0, st.apps * 0.75) * exp(-COALESCE(ls.goals_against::NUMERIC / NULLIF(ls.played, 0), 1.4)) END
           + 0.5 * st.apps * COALESCE((ls.won * 4 + ls.drawn)::NUMERIC / NULLIF(ls.played, 0), 1.75) AS pts
      FROM core.squads s
      JOIN core.seasons se ON se.id = s.season_id AND se.is_current
      JOIN core.leagues l ON l.id = se.league_id AND l.code = p_league
      JOIN game.player_season_stats st ON st.season_id = s.season_id AND st.player_id = s.player_id
      LEFT JOIN core.league_standings ls ON ls.league_id = l.id AND ls.team_id = s.team_id
     WHERE s.valid_to IS NULL),
  scored AS (
    SELECT b.*, 0.65 * pts / team_games + 0.25 * pts / GREATEST(apps, 4)
                + 0.6 * GREATEST(COALESCE(rating, 6.3) - 6.3, -0.5) * LEAST(1, 1.2 * apps / team_games) AS i
      FROM base b WHERE apps > 0),
  ranked AS (
    SELECT s.*, percent_rank() OVER (PARTITION BY pos ORDER BY 0.85 * p_i + 0.15 * p_r) AS pct
      FROM (SELECT x.*, percent_rank() OVER (PARTITION BY pos ORDER BY i) AS p_i,
                        percent_rank() OVER (PARTITION BY pos ORDER BY rep) AS p_r FROM scored x) s)
  SELECT id, player_id, team_id, pos, fantasy_price,
         CASE WHEN pct >= 0.90 THEN 5 WHEN pct >= 0.70 THEN 4 WHEN pct >= 0.40 THEN 3 WHEN pct >= 0.15 THEN 2 ELSE 1 END::NUMERIC,
         round(i::NUMERIC, 2), price_locked FROM ranked
  UNION ALL
  SELECT id, player_id, team_id, pos, fantasy_price, CASE WHEN rep >= 4 THEN 2 ELSE 1 END::NUMERIC, 0, price_locked FROM base WHERE apps = 0
$$;

CREATE OR REPLACE FUNCTION game.reprice_from_stats(p_league TEXT, p_dry BOOLEAN DEFAULT TRUE)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = game, core, public AS $$
DECLARE v_out JSONB; n_all INT; n_ch INT; v_changes JSONB;
BEGIN
  IF NOT game.can_write_data() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  SELECT count(*), count(*) FILTER (WHERE NOT locked AND new_price IS DISTINCT FROM old_price),
         COALESCE(jsonb_object_agg(player_id, jsonb_build_array(old_price, new_price)) FILTER (WHERE NOT locked AND new_price IS DISTINCT FROM old_price), '{}'::jsonb)
    INTO n_all, n_ch, v_changes FROM game.stats_prices(p_league);
  v_out := jsonb_build_object('ok', TRUE, 'league', p_league, 'dry', p_dry, 'priced', n_all, 'changed', n_ch);
  IF n_all < 11 THEN RETURN v_out || jsonb_build_object('ok', FALSE, 'reason', 'not enough season lines'); END IF;
  IF p_dry THEN RETURN v_out; END IF;
  UPDATE core.squads s
     SET fantasy_price = p.new_price, tier = (6 - p.new_price)::SMALLINT, rated = TRUE, value_source = 'stats', value_at = now()
    FROM game.stats_prices(p_league) p
   WHERE s.id = p.squad_id AND NOT p.locked
     AND (s.fantasy_price, s.tier, s.value_source) IS DISTINCT FROM (p.new_price, (6 - p.new_price)::SMALLINT, 'stats');
  INSERT INTO game.audit_logs (actor, entity, entity_id, action, new_value, reason)
  VALUES (COALESCE(auth.uid()::TEXT, 'system:stats'), 'league_prices', p_league, 'reprice_from_stats', v_out || jsonb_build_object('changes', v_changes), 'db/74');
  RETURN v_out;
END $$;
REVOKE ALL ON FUNCTION game.stats_prices(TEXT), game.reprice_from_stats(TEXT, BOOLEAN) FROM PUBLIC, anon, authenticated;

/* §4 ------------------------------------------------------------------ *
 * One step for one league per tick, so a night of ticks brings all four leagues around:
 *   idle → names_fetch → fetched → plan, guard, apply, ask for season lines → stats → reprice → idle
 * A plan that would close or add more than an eighth of a league is a bad answer from the provider:
 * it is left for the admin screen and nothing changes.
 * -------------------------------------------------------------------- */
CREATE OR REPLACE FUNCTION game.squads_tick()
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = game, core, public AS $$
DECLARE a game.squads_auto; r JSONB; v_limit INT; v_url TEXT; v_token TEXT; v_note JSONB;
BEGIN
  PERFORM set_config('request.jwt.claims', '{"role":"service_role"}', TRUE);
  IF NOT COALESCE((SELECT squads_auto AND enabled FROM game.ingest_config WHERE id), FALSE) THEN RETURN jsonb_build_object('off', TRUE); END IF;
  INSERT INTO game.squads_auto (league_code)
  SELECT l.code FROM core.leagues l JOIN game.ingest_sources i ON i.league_id = l.id AND i.enabled ON CONFLICT DO NOTHING;

  SELECT q.* INTO a FROM game.squads_auto q JOIN core.leagues l ON l.code = q.league_code
    JOIN game.ingest_sources i ON i.league_id = l.id AND i.enabled
   WHERE (q.step <> 'idle' OR q.done_at IS NULL OR q.done_at < now() - INTERVAL '6 days 12 hours')
     AND NOT EXISTS (SELECT 1 FROM game.gameweeks g JOIN core.seasons s ON s.id = g.season_id
                      WHERE COALESCE(g.league_id, s.league_id) = l.id AND g.status = 'open')
   ORDER BY (q.step <> 'idle') DESC, q.done_at NULLS FIRST, q.league_code LIMIT 1;
  IF a.league_code IS NULL THEN RETURN jsonb_build_object('due', 0); END IF;

  -- an answer that is hours old is not acted on
  IF a.step <> 'idle' AND a.step_at < now() - INTERVAL '3 hours' THEN a.step := 'idle'; END IF;

  IF a.step = 'idle' THEN
    r := game.names_fetch(a.league_code);
    UPDATE game.squads_auto SET step = CASE WHEN (r->>'ok')::BOOLEAN THEN 'fetched' ELSE 'idle' END, step_at = now(),
           done_at = CASE WHEN (r->>'ok')::BOOLEAN THEN done_at ELSE now() END, note = r WHERE league_code = a.league_code;
  ELSIF a.step = 'fetched' THEN
    r := game.squad_sync_plan(a.league_code);
    v_limit := GREATEST(12, COALESCE((r->>'ours')::INT, 0) / 8);
    v_note := jsonb_build_object('plan', r);
    IF COALESCE((r->>'ok')::BOOLEAN, FALSE) THEN
      IF COALESCE((r #>> '{items,left}')::INT, 0) > v_limit OR COALESCE((r #>> '{items,new}')::INT, 0) > v_limit
         OR COALESCE((r #>> '{items,transfer}')::INT, 0) > v_limit THEN
        v_note := v_note || jsonb_build_object('held', TRUE);
      ELSE
        r := game.squad_sync_apply((r->>'runId')::BIGINT);
        v_note := jsonb_build_object('applied', r->'applied');
      END IF;
    END IF;
    SELECT regexp_replace(function_url, '[^/]+$', 'dubid-season-stats'), token INTO v_url, v_token FROM game.ingest_secrets WHERE id;
    IF v_url IS NOT NULL THEN
      PERFORM net.http_post(url := v_url, headers := jsonb_build_object('content-type', 'application/json', 'x-ingest-token', v_token),
                            body := jsonb_build_object('league', a.league_code), timeout_milliseconds := 120000);
    END IF;
    UPDATE game.squads_auto SET step = 'stats', step_at = now(), note = v_note WHERE league_code = a.league_code;
  ELSE
    -- no fresh season lines → the prices stay as they are
    IF EXISTS (SELECT 1 FROM game.player_season_stats st JOIN core.seasons s ON s.id = st.season_id JOIN core.leagues l ON l.id = s.league_id
                WHERE l.code = a.league_code AND st.as_of >= a.step_at) THEN
      r := game.reprice_from_stats(a.league_code, FALSE);
    ELSE
      r := jsonb_build_object('ok', FALSE, 'reason', 'no fresh season lines');
    END IF;
    UPDATE game.squads_auto SET step = 'idle', step_at = now(), done_at = now(), note = a.note || jsonb_build_object('prices', r) WHERE league_code = a.league_code;
  END IF;
  -- old runs are history nobody reads: the last four of each league stay
  DELETE FROM game.squad_sync_items i USING (SELECT id, row_number() OVER (PARTITION BY league_code ORDER BY id DESC) n FROM game.squad_sync_runs) o
   WHERE i.run_id = o.id AND o.n > 4;
  RETURN jsonb_build_object('league', a.league_code, 'step', a.step, 'result', r);
END $$;
REVOKE ALL ON FUNCTION game.squads_tick() FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION game.admin_squads_auto(p_enabled BOOLEAN DEFAULT NULL)
RETURNS JSONB LANGUAGE plpgsql SECURITY DEFINER SET search_path = game, core, public AS $$
BEGIN
  IF NOT game.is_admin() THEN RAISE EXCEPTION 'ADMIN_REQUIRED'; END IF;
  IF p_enabled IS NOT NULL THEN
    UPDATE game.ingest_config SET squads_auto = p_enabled WHERE id;
    INSERT INTO game.audit_logs (actor, entity, entity_id, action, new_value, reason)
    VALUES (COALESCE(auth.uid()::TEXT, 'admin'), 'ingest_config', 'squads_auto', 'toggle', to_jsonb(p_enabled), 'db/74');
  END IF;
  RETURN jsonb_build_object('enabled', (SELECT squads_auto FROM game.ingest_config WHERE id),
    'leagues', COALESCE((SELECT jsonb_agg(jsonb_build_object('league', q.league_code, 'step', q.step, 'doneAt', q.done_at, 'note', q.note,
        'prices', (SELECT jsonb_object_agg(z.pr, z.n) FROM (SELECT s.fantasy_price::INT AS pr, count(*) n FROM core.squads s JOIN core.seasons se ON se.id = s.season_id AND se.is_current
                     JOIN core.leagues l ON l.id = se.league_id AND l.code = q.league_code WHERE s.valid_to IS NULL AND s.fantasy_price IS NOT NULL GROUP BY 1) z)) ORDER BY q.league_code)
      FROM game.squads_auto q), '[]'::jsonb));
END $$;
REVOKE ALL ON FUNCTION game.admin_squads_auto(BOOLEAN) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION game.admin_squads_auto(BOOLEAN) TO authenticated;

DO $cron$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_extension WHERE extname = 'pg_cron') THEN
    PERFORM cron.unschedule(jobid) FROM cron.job WHERE jobname = 'dubid-squads';
    -- 04:00–06:59 in Athens in winter (05:00–07:59 in summer), every ten minutes: 18 ticks, 12 are enough for four leagues
    PERFORM cron.schedule('dubid-squads', '4-59/10 2-4 * * *', 'SELECT game.squads_tick();');
  END IF;
END $cron$;

INSERT INTO game.schema_migrations (version, note) VALUES
  ('74', 'סגלים מתעדכנים לבד פעם בשבוע, תמחור לפי נתוני העונה של כל שחקן')
ON CONFLICT (version) DO NOTHING;
COMMIT;
