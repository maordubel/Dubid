-- =====================================================================
--  db/75 — house players pick only players the data provider knows
--
--  28.12.2026: en-17 waited a day for its results because one house lineup
--  held a reserve goalkeeper with no scores365 link. He could never get stats,
--  so the coverage check blocked the round until its 24-hour window passed.
--  An unlinked player now ranks with a club that has no match: last resort only.
--  People may still pick him; the 24-hour rule covers that case.
-- =====================================================================
BEGIN;

CREATE OR REPLACE FUNCTION game.house_submit(p_user UUID, p_gw UUID, p_mode TEXT)
RETURNS UUID
LANGUAGE plpgsql SECURITY DEFINER
SET search_path = game, core, public
AS $$
DECLARE
  hp        game.house_players;
  g         game.gameweeks;
  v_key     TEXT;
  v_form    TEXT;
  v_rows    INT[];
  v_need    JSONB;
  v_budget  NUMERIC;
  v_size    INT;
  v_spent   NUMERIC := 0;
  v_left    INT;
  v_minp    NUMERIC;
  v_hist    BOOLEAN;
  v_linked  BOOLEAN;
  v_teams   UUID[] := '{}';
  v_pid     UUID[] := '{}';
  v_tid     UUID[] := '{}';
  v_pos     TEXT[] := '{}';
  v_price   NUMERIC[] := '{}';
  v_q       DOUBLE PRECISION[] := '{}';
  v_lineup  UUID;
  v_cap     INT := 1;
  v_vice    INT := NULL;
  v_best    DOUBLE PRECISION;
  v_sc      DOUBLE PRECISION;
  v_pass    INT;
  v_need0   JSONB;
  r         RECORD;
  i         INT;
  v_order   INT;
  v_alt     TEXT[];
BEGIN
  SELECT * INTO hp FROM game.house_players WHERE user_id = p_user;
  IF hp.user_id IS NULL THEN RAISE EXCEPTION 'NOT_HOUSE_PLAYER'; END IF;
  SELECT * INTO g FROM game.gameweeks WHERE id = p_gw;
  IF g.id IS NULL THEN RAISE EXCEPTION 'GAMEWEEK_NOT_FOUND'; END IF;
  IF g.status NOT IN ('open','draft') OR now() >= g.lock_at THEN RAISE EXCEPTION 'GAMEWEEK_LOCKED'; END IF;

  IF EXISTS (SELECT 1 FROM game.user_lineups WHERE user_id = p_user AND gameweek_id = p_gw
                AND mode = p_mode AND status IN ('submitted','locked','scored')) THEN
    RETURN (SELECT id FROM game.user_lineups WHERE user_id = p_user AND gameweek_id = p_gw AND mode = p_mode);
  END IF;

  v_key  := g.code || ':' || p_mode || ':' || p_user::TEXT;
  v_size := COALESCE((SELECT lineup_size FROM game.mode_config WHERE mode = p_mode),
                     CASE p_mode WHEN 'five' THEN 5 ELSE 11 END);
  v_budget := (SELECT budget FROM game.mode_config WHERE mode = p_mode);

  /* מערך: המועדף, ובחמישית מהמחזורים — אחר. */
  v_form := CASE p_mode WHEN 'five' THEN hp.formation_five ELSE hp.formation_full END;
  IF game.house_u(v_key || ':switch') < 0.20 THEN
    v_alt := CASE p_mode WHEN 'five' THEN ARRAY['2-1-1','1-2-1']
             ELSE ARRAY['4-3-3','4-4-2','3-5-2','4-2-3-1','3-4-3','5-3-2'] END;
    v_form := v_alt[1 + floor(game.house_u(v_key || ':alt') * array_length(v_alt, 1))::INT];
  END IF;
  v_rows := string_to_array(v_form, '-')::INT[];
  v_need := jsonb_build_object(
    'GK', 1, 'DEF', v_rows[1], 'FWD', v_rows[array_length(v_rows, 1)],
    'MID', (SELECT COALESCE(sum(x), 0) FROM unnest(v_rows[2:array_length(v_rows, 1) - 1]) x));
  IF 1 + (SELECT sum(x) FROM unnest(v_rows) x) <> v_size THEN
    RAISE EXCEPTION 'FORMATION_SIZE: % for %', v_form, p_mode;
  END IF;

  SELECT EXISTS (
    SELECT 1 FROM core.player_match_stats pms
      JOIN core.weekly_matches m ON m.id = pms.match_id
      JOIN game.gameweeks pg ON pg.id = m.gameweek_id
     WHERE pg.season_id = g.season_id AND pg.status = 'published') INTO v_hist;

  /* a player the provider does not know has no stats after the match, and one such pick
     holds the whole round's results for a day. A season with no links at all: no preference. */
  SELECT EXISTS (
    SELECT 1 FROM core.squads sq
      JOIN core.external_refs x ON x.entity_id = sq.player_id
       AND x.entity_type = 'player' AND x.provider = 'scores365'
     WHERE sq.season_id = g.season_id AND sq.valid_to IS NULL) INTO v_linked;

  SELECT COALESCE(min(GREATEST(COALESCE(fantasy_price, 1), 0)), 0) INTO v_minp
    FROM core.squads WHERE season_id = g.season_id AND valid_to IS NULL AND status = 'active';

  /* שלושה מעברים, כל אחד מאפס: לפי הטעם · מהזול, רק קבוצות שמשחקות במחזור ·
     ורק אם גם זה לא סוגר הרכב — מהזול, גם מקבוצה בלי משחק. בחירה חמדנית שנחנקה
     בתקציב באמצע לא ממשיכה מהמקום שבו נתקעה: היא מתחילה מחדש בדרך זולה יותר. */
  v_need0 := v_need;
  FOR v_pass IN 1..3 LOOP
    EXIT WHEN array_length(v_pid, 1) = v_size;
    v_teams := '{}'; v_pid := '{}'; v_tid := '{}'; v_pos := '{}'; v_price := '{}'; v_q := '{}';
    v_spent := 0; v_need := v_need0;
    FOR r IN
  WITH fx AS (
    SELECT home_team_id AS t FROM core.weekly_matches
     WHERE gameweek_id = g.id AND COALESCE(status, '') NOT IN ('postponed','cancelled','abandoned')
    UNION
    SELECT away_team_id FROM core.weekly_matches
     WHERE gameweek_id = g.id AND COALESCE(status, '') NOT IN ('postponed','cancelled','abandoned')
  ), recent AS (
    SELECT id FROM game.gameweeks
     WHERE season_id = g.season_id AND status = 'published' AND id <> g.id
     ORDER BY number DESC LIMIT 3
  ), form AS (
    SELECT pms.player_id,
           count(*) AS apps,
           count(*) FILTER (WHERE pms.started) AS starts,
           COALESCE(sum(pms.minutes), 0) AS mins,
           COALESCE(sum(pms.goals), 0) AS goals,
           COALESCE(sum(pms.assists), 0) AS assists,
           count(*) FILTER (WHERE pms.clean_sheet) AS cs
      FROM core.player_match_stats pms
      JOIN core.weekly_matches m ON m.id = pms.match_id
     WHERE m.gameweek_id IN (SELECT id FROM recent)
     GROUP BY pms.player_id
  ), c AS (
    SELECT DISTINCT ON (sq.player_id)
           sq.player_id, sq.team_id, sq.position::TEXT AS position,
           GREATEST(COALESCE(sq.fantasy_price, 1), 0) AS price,
           f.apps, f.starts, f.mins, f.goals, f.assists, f.cs,
           (fx.t IS NOT NULL AND (NOT v_linked OR EXISTS (
              SELECT 1 FROM core.external_refs x
               WHERE x.entity_type = 'player' AND x.provider = 'scores365'
                 AND x.entity_id = sq.player_id))) AS plays
      FROM core.squads sq
      LEFT JOIN fx ON fx.t = sq.team_id
      LEFT JOIN form f ON f.player_id = sq.player_id
     WHERE sq.season_id = g.season_id AND sq.valid_to IS NULL AND sq.status = 'active'
     ORDER BY sq.player_id, sq.valid_from DESC
  ), q AS (
    SELECT c.*,
           LEAST(c.price / 5.0, 1.0) AS pn,
           CASE
             WHEN c.apps IS NULL AND v_hist THEN 0.10                 -- לא שיחק לאחרונה
             WHEN c.apps IS NULL THEN 0.50                            -- אין עדיין היסטוריה
             WHEN c.mins = 0 THEN 0.05                                -- ספסל
             ELSE LEAST(1.0, (c.starts + c.mins / 90.0 + 1.5 * c.goals + c.assists
                              + CASE WHEN c.position IN ('GK','DEF') THEN 0.7 * c.cs ELSE 0 END)
                             / (2.6 * c.apps))
           END AS fn,
           game.house_u(v_key || ':' || c.player_id::TEXT) AS nz
      FROM c
  )
  SELECT q.player_id, q.team_id, q.position, q.price,
         0.5 * q.pn + 0.5 * q.fn AS qual,
         (CASE hp.style
            WHEN 'chalk'        THEN (0.5 * q.pn + 0.5 * q.fn) + 0.15 * q.nz
            WHEN 'value'        THEN (0.5 * q.pn + 0.5 * q.fn) - 0.30 * q.pn + 0.20 * q.nz
            WHEN 'differential' THEN (0.5 * q.pn + 0.5 * q.fn) - CASE WHEN q.price >= 4 THEN 0.22 ELSE 0 END + 0.30 * q.nz
            WHEN 'homer'        THEN (0.5 * q.pn + 0.5 * q.fn) + CASE WHEN q.team_id = hp.fav_team_id THEN 0.45 ELSE 0 END + 0.20 * q.nz
            ELSE                     0.6 * (0.5 * q.pn + 0.5 * q.fn) + 0.50 * q.nz
          END)
         + CASE WHEN q.team_id = hp.fav_team_id THEN 0.08 ELSE 0 END
         -- קבוצה בלי משחק במחזור (נדחה) — רק אם אין ברירה.
         - CASE WHEN q.plays THEN 0 ELSE 5 END AS score
    FROM q
   ORDER BY CASE WHEN v_pass = 1 THEN 0 WHEN q.plays THEN q.price ELSE 100 + q.price END,
            score DESC, q.player_id
    LOOP
      EXIT WHEN COALESCE(array_length(v_pid, 1), 0) = v_size;
      CONTINUE WHEN r.team_id = ANY (v_teams) OR r.player_id = ANY (v_pid);
      CONTINUE WHEN v_pass < 3 AND r.score < -1;   -- קבוצה בלי משחק במחזור: רק במעבר האחרון
      CONTINUE WHEN COALESCE((v_need->>r.position)::INT, 0) <= 0;
      v_left := v_size - COALESCE(array_length(v_pid, 1), 0);
      CONTINUE WHEN v_budget IS NOT NULL AND v_spent + r.price + (v_left - 1) * v_minp > v_budget;
      v_pid   := v_pid   || r.player_id;
      v_tid   := v_tid   || r.team_id;
      v_teams := v_teams || r.team_id;
      v_pos   := v_pos   || r.position;
      v_price := v_price || r.price;
      v_q     := v_q     || r.qual;
      v_spent := v_spent + r.price;
      v_need  := jsonb_set(v_need, ARRAY[r.position], to_jsonb((v_need->>r.position)::INT - 1));
    END LOOP;
  END LOOP;

  IF COALESCE(array_length(v_pid, 1), 0) <> v_size THEN
    RAISE EXCEPTION 'HOUSE_NOT_ENOUGH_PLAYERS: % of %', COALESCE(array_length(v_pid, 1), 0), v_size;
  END IF;
  IF v_budget IS NOT NULL AND v_spent > v_budget THEN
    RAISE EXCEPTION 'OVER_BUDGET: % > %', v_spent, v_budget;
  END IF;

  /* קפטן: הכי טוב בהתקפה/קישור, עם קצת טעם אישי. אוהד — מהקבוצה שלו. */
  v_best := -1;
  FOR i IN 1..v_size LOOP
    v_sc := v_q[i]
          + CASE v_pos[i] WHEN 'FWD' THEN 0.15 WHEN 'MID' THEN 0.08 WHEN 'GK' THEN -0.4 ELSE 0 END
          + 0.20 * game.house_u(v_key || ':cap:' || v_pid[i]::TEXT)
          + CASE WHEN hp.style = 'homer' AND v_tid[i] = hp.fav_team_id AND v_pos[i] IN ('MID','FWD')
                 THEN 0.6 ELSE 0 END;
    IF v_sc > v_best THEN v_best := v_sc; v_cap := i; END IF;
  END LOOP;
  IF game.house_u(v_key || ':vice') < 0.5 THEN
    v_best := -1;
    FOR i IN 1..v_size LOOP
      CONTINUE WHEN i = v_cap OR v_pos[i] = 'GK';
      IF v_q[i] > v_best THEN v_best := v_q[i]; v_vice := i; END IF;
    END LOOP;
  END IF;

  DELETE FROM game.user_lineups WHERE user_id = p_user AND gameweek_id = p_gw AND mode = p_mode;
  INSERT INTO game.user_lineups (user_id, gameweek_id, mode, formation, status, submitted_at, team_name)
  VALUES (p_user, p_gw, p_mode, v_form, 'draft', now(), hp.team_name)
  RETURNING id INTO v_lineup;

  /* מספור כמו בקליינט: שוער, הגנה, קישור, התקפה. */
  v_order := 0;
  FOR r IN
    SELECT x.i FROM generate_subscripts(v_pid, 1) AS x(i)
     ORDER BY array_position(ARRAY['GK','DEF','MID','FWD'], v_pos[x.i]), v_q[x.i] DESC
  LOOP
    v_order := v_order + 1;
    INSERT INTO game.user_lineup_slots
      (lineup_id, slot_no, player_id, team_id, position, price, is_captain, is_vice, is_bench)
    VALUES (v_lineup, v_order, v_pid[r.i], v_tid[r.i], v_pos[r.i]::core.position, v_price[r.i],
            r.i = v_cap, COALESCE(r.i = v_vice, FALSE), FALSE);
  END LOOP;

  /* אותו שער כמו בן אדם: הטריגר מריץ את `assert_lineup_valid`. */
  UPDATE game.user_lineups SET status = 'submitted', submitted_at = now() WHERE id = v_lineup;

  PERFORM game.log_activity(p_user, 'bot_submit', p_mode, g.code,
            COALESCE(hp.team_name, (SELECT display_name FROM game.users WHERE id = p_user)));
  RETURN v_lineup;
END;
$$;
REVOKE ALL ON FUNCTION game.house_submit(UUID, UUID, TEXT) FROM PUBLIC, anon, authenticated;

INSERT INTO game.schema_migrations (version, note) VALUES
  ('75', 'משתתפי הבית בוחרים רק שחקנים שמקור הנתונים מכיר')
ON CONFLICT (version) DO NOTHING;
COMMIT;
