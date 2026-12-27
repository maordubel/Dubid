/**
 * SquadPicker.tsx — בחירת סגל עם מפת כיסוי קבוצות.
 *
 * הרעיון המרכזי: המשתמש לא אמור *לגלות* את החוק דרך הודעת שגיאה.
 * הוא אמור לראות אותו כל הזמן. לכן מעל המגרש יש רצועת "כיסוי קבוצות"
 * שמראה בכל רגע אילו מ-14 הקבוצות כבר מיוצגות ואילו עוד פנויות,
 * ובגיליון הבחירה שחקנים מקבוצה תפוסה מוצגים נעולים ולא נעלמים —
 * ככה המשתמש מבין למה, ורואה את מי הוא צריך להחליף.
 */
import { fetchPreviousLineup, planCopy, type PoolInfo, type PreviousLoad } from '../lib/previousLineup.ts';
import { selectedLeague } from '../lib/league.ts';
import { track } from '../lib/analytics.ts';
import { useDialog } from '../lib/useDialog.ts';
import { matchesPlayer, normSearch } from '../lib/playerNames.ts';
import { useEffect, useMemo, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import {
  teamCoverage, validateLineup, formatIssue, teamBlock,
} from '../lib/scoring/validate.ts';
import { Footballer } from './Footballer.tsx';
import { teamColor } from '../data/teamColors.ts';
import { TeamCrest } from './TeamCrest.tsx';
import { TeamTag } from './TeamTag.tsx';
import { Pitch } from './Pitch.tsx';
import { FormationPicker } from './FormationPicker.tsx';
import {
  formationsFor, HUD_W_PX, HUD_W_CQW, HUD_H, HUD_INSET,
} from '../lib/formation.ts';
import { PRESS } from '../lib/pressPalette.ts';
import { reducedMotion } from '../lib/reducedMotion.ts';
import { modeTheme } from '../lib/modeTheme.ts';
import type { RuleSet } from '../lib/scoring/rules.ts';
import type { Lineup, LineupSlot, Position } from '../lib/scoring/types.ts';
import { useI18n } from '../lib/i18n/index.tsx';
import type { DictKey } from '../lib/i18n/dict.ts';

export interface PoolPlayer {
  id: string;
  teamId: string;
  position: Position;
  name: string;         // כבר מותאם לשפת המשתמש בשרת
  nameShort: string;
  /** מספר חולצה. מוצג בעיגול על הדמות המצוירת. */
  shirt?: number | null;
  form?: number;
  price?: number;
  /** ★ D09: מצב זמינות מהשרת. undefined = כשיר. */
  status?: 'injured' | 'suspended';
}

export interface TeamMeta {
  id: string;
  short: string;        // 'מ״ח'
  name: string;         // 'מכבי חיפה'
  color?: string;
}

const POSITION_KEY: Record<Position, DictKey> = {
  GK: 'lineup.pos.GK', DEF: 'lineup.pos.DEF', MID: 'lineup.pos.MID', FWD: 'lineup.pos.FWD',
};

export interface SquadPickerProps {
  lineup: Lineup;
  pool: PoolPlayer[];
  teams: TeamMeta[];
  rules: RuleSet;
  onAssign: (slotNo: number, player: PoolPlayer) => void;
  onClear: (slotNo: number) => void;
  onCaptain: (playerId: string) => void;
  onSubmit: () => void;
  /** קיצור היריבה במחזור הנוכחי, לפי מזהה קבוצה — "נגד מי משחקים" בגיליון הבחירה. */
  opponentShortByTeam?: Record<string, string>;
  /** ★ U02/M04: שם מלא + בית/חוץ + שעה — לשורות בגיליון הבחירה. */
  opponentLongByTeam?: Record<string, string>;
  /** מצב 5 על 5: מציג עמודת/תג מחיר ליד כל שחקן, בבורר ובמגרש. */
  pricing?: boolean;
  /**
   * תקציב במיליוני יורו. כשהוא מוגדר, הבורר הופך לאילוץ חי:
   * מחוון תקציב דביק, ושחקנים יקרים מדי מסומנים כלא זמינים.
   */
  budget?: number;
  /** בחירת סגן קפטן. בלי זה תג ה-V לא מוצג. */
  onVice?: (playerId: string) => void;
  /** החלפת מערך טקטי. בלי זה הבורר לא מוצג. */
  onFormation?: (formation: string) => void;
  /** שחקנים שנפלו בהחלפת המערך האחרונה — מוצגים כהודעה. */
  droppedNames?: string[];
  /** מצב המשחק. קובע את פס הזהות בקצה המגרש ואת נוסח הטקטיקה. */
  mode?: 'five' | 'full';
  /** ★ H04: "Use last round's lineup" — קוד מחזור היעד; בלי → הכפתור לא מוצג. */
  copyFromGw?: string;
  /** ★ H04: החלפת הטיוטה כולה בפעולה אחת (העתקה / Undo). */
  onReplaceDraft?: (l: Lineup) => void;
}

export function SquadPicker(props: SquadPickerProps) {
  const {
    lineup, pool, teams, rules, onAssign, onClear, onCaptain, onSubmit,
    opponentShortByTeam, opponentLongByTeam, pricing, budget, onVice, onFormation, droppedNames,
    mode = 'full', copyFromGw, onReplaceDraft,
  } = props;
  const { t, locale } = useI18n();
  const [picking, setPicking] = useState<LineupSlot | null>(null);
  /** ★ מילוי רצוף: מהכפתור הראשי, כל בחירה פותחת את העמדה הריקה הבאה. לחיצה על משבצת — בחירה אחת. */
  const [guided, setGuided] = useState(false);
  const [captainOpen, setCaptainOpen] = useState(false);
  /** ★ מי נחת עכשיו על הדשא. `id` משתנה בכל בחירה, כדי שהחלפה באותה משבצת תונפש שוב. */
  const [landed, setLanded] = useState<{ slotNo: number; id: number } | null>(null);
  const nextStep = useRef<number | undefined>(undefined);
  useEffect(() => () => clearTimeout(nextStep.current), []);
  /** ★ נייד: לחיצה על שחקן שנבחר פותחת פעולות (קפטן/סגן/החלפה/הסרה). */
  const [acting, setActing] = useState<number | null>(null);
  const [sheet, setSheet] = useState<'teams' | 'formation' | 'budget' | null>(null);

  /** הודעה חולפת אחת. עדיפה על ערימת התראות שדוחפת את המגרש. */
  const notice = droppedNames && droppedNames.length > 0
    ? t('lineup.picker.formationChanged', { names: droppedNames.join(', ') })
    : null;

  // ★ מקור אמת אחד לעלות. חושב כאן ולא מתקבל כ-prop, כי אחרת
  //   המחוון והבדיקה "אפשר להרשות?" יכולים להיפרד — וזה בדיוק
  //   הבאג שבו המשתמש רואה "נשארו 3M" ומקבל שגיאת חריגה.
  const priceById = useMemo(() => new Map(pool.map((p) => [p.id, p.price ?? 0])), [pool]);
  const spent = useMemo(
    () => lineup.slots.reduce((sum, s) => sum + (s.playerId ? priceById.get(s.playerId) ?? 0 : 0), 0),
    [lineup.slots, priceById],
  );
  const remaining = budget !== undefined ? budget - spent : undefined;

  const filled = lineup.slots.filter((s) => s.playerId).length;
  const issues = useMemo(() => validateLineup(lineup, rules), [lineup, rules]);
  const theme = modeTheme(mode);
  /* ★ H04: חריגה מהתקציב (למשל אחרי העתקה במחירים של היום) חוסמת גם כאן */
  const over = remaining !== undefined && remaining < -1e-9 ? -remaining : 0;
  const ready = issues.length === 0 && over === 0;
  /* ★ H04: העתקה + Undo */
  const [copyOpen, setCopyOpen] = useState(false);
  const [undo, setUndo] = useState<Lineup | null>(null);
  useEffect(() => {
    if (!undo) return;
    const id = setTimeout(() => setUndo(null), 15_000);
    return () => clearTimeout(id);
  }, [undo]);
  const poolInfo = useMemo(() => new Map(pool.map((p) => [p.id, {
    id: p.id, teamId: p.teamId, position: p.position, price: p.price, name: p.name, status: p.status }])), [pool]);

  const coverage = useMemo(
    () => teamCoverage(lineup, teams.map((t) => t.id), rules),
    [lineup, teams, rules],
  );
  const teamById = useMemo(() => new Map(teams.map((t) => [t.id, t])), [teams]);

  const size = rules.constraints.lineupSize;
  const nextEmpty = lineup.slots.find((x) => !x.playerId) ?? null;
  const needCaptain = !nextEmpty && issues[0]?.code === 'captain_missing';
  /** ★ הכפתור הראשי תמיד מוביל לצעד הבא: עמדה ריקה → קפטן → תקציב → נעילה. */
  const advance = () => {
    clearTimeout(nextStep.current);
    if (ready) return onSubmit();
    if (nextEmpty) { setGuided(true); setPicking(nextEmpty); return; }
    if (needCaptain) { setCaptainOpen(true); return; }
    if (over > 0) setSheet('budget');
  };
  const canAdvance = ready || !!nextEmpty || needCaptain || over > 0;

  /**
   * ★ המהפך במובייל.
   *
   * מה היה: כותרת, רצועת כיסוי, פס תקציב ובורר מערכים — כל אחד
   * שורה מלאה, בזה אחר זה. יחד הם בלעו את חצי המסך, המגרש נדחף
   * מתחת לקפל, והמשתמש ראה חצי מגרש שנגלל.
   *
   * מה עכשיו: **שורת בקרה אחת** של צ׳יפים. כל צ׳יפ מציג את המספר
   * שחשוב (3/14 · 4.0M · 2-1-1) ונפתח לגיליון בלחיצה. כל מה
   * שנחסך הולך למגרש.
   *
   * המגרש מקבל `fit="height"` — הוא ממלא בדיוק את מה שנשאר
   * ונראה במלואו. אין גלילה במסך הזה בכלל.
   */
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ControlBar
        coverage={coverage}
        filled={filled}
        size={rules.constraints.lineupSize}
        formation={lineup.formation}
        canChangeFormation={!!onFormation && formationsFor(rules.constraints.lineupSize).length > 1}
        onOpen={setSheet}
      />

      {/* ---- המגרש — כל מה שנשאר, ובלי גלילה ---- */}
      <div className="grid min-h-0 flex-1 place-items-center px-2 py-2">
        {/* ★ שוליים של נייר סביב הדשא.
            בכרטיס העיתון המגרש מודפס על הדף, ומה שהופך אותו
            ל"מודפס" הוא בדיוק השוליים הבהירים סביבו. בלעדיהם
            הוא סתם מלבן ירוק שמרחף על רקע כהה. */}
        <Pitch
          formation={lineup.formation}
          fit="height"
          accent={theme.accent}
          frameColor={PRESS.paper}
          overlay={budget !== undefined ? (
            <BudgetHud
              budget={budget}
              spent={spent}
              filled={filled}
              size={rules.constraints.lineupSize}
              onOpen={() => setSheet('budget')}
            />
          ) : undefined}
          renderSlot={(slotNo) => {
            const slot = lineup.slots.find((x) => x.slotNo === slotNo);
            if (!slot) return null;
            return (
              <SlotCard
                slot={slot}
                player={pool.find((p) => p.id === slot.playerId)}
                team={teamById.get(slot.teamId)}
                pricing={pricing}
                opponent={slot.teamId ? opponentShortByTeam?.[slot.teamId] : undefined}
                landed={landed?.slotNo === slot.slotNo ? landed.id : undefined}
                onPick={() => { clearTimeout(nextStep.current); setGuided(false); setPicking(slot); }}
                onOpen={() => { clearTimeout(nextStep.current); setActing(slot.slotNo); }}
              />
            );
          }}
        />
      </div>

      {/* ---- CTA + הודעות ---- */}
      {/*
        ★ ההודעה עוגנת ל-CTA, לא למסך.
        קודם היא הייתה `absolute bottom-[7.5rem]` בלי אב ממוקם — כלומר
        מרחק קסם מתחתית ה-viewport, שנשבר בכל שינוי גובה של הניווט או
        של סרגל הכתובות. עכשיו `bottom-full` על אב `relative`: תמיד
        בדיוק מעל הכפתור, בלי מספרים.
      */}
      <div className="relative shrink-0 border-t border-gold/15 bg-night/95 px-4 pb-3 pt-2.5 backdrop-blur">
        {undo && onReplaceDraft && (
          <div className="absolute inset-x-0 bottom-full z-10 px-4 pb-2">
            <p role="status" className="mx-auto flex max-w-sm items-center justify-between gap-2 rounded-xl bg-armband/95 px-3 py-2 text-[13px] font-bold text-night shadow-lg">
              <span>{t('copy.done')}</span>
              <button type="button" className="tap shrink-0 rounded-full bg-night px-3 py-1 text-[12.5px] font-black text-chalk"
                      onClick={() => { onReplaceDraft(undo); setUndo(null); track('previous_lineup_undone', { league_code: selectedLeague(), mode }); }}>
                {t('copy.undo')}
              </button>
            </p>
          </div>
        )}
        {!undo && (notice || (!ready && !nextEmpty && !needCaptain)) && (
          <div className="pointer-events-none absolute inset-x-0 bottom-full z-10 px-4 pb-2">
            <p
              role={notice ? 'status' : 'alert'}
              className={`mx-auto max-w-sm rounded-xl px-3 py-2 text-center text-xs
                          shadow-lg backdrop-blur ${
                            notice ? 'bg-armband/90 text-night' : 'bg-flare/90 text-white'
                          }`}
            >
              {notice ?? (issues[0] ? formatIssue(issues[0], locale) : t('lineup.picker.overBudget', { m: over.toFixed(1) }))}
            </p>
          </div>
        )}
        {copyFromGw && onReplaceDraft && filled < rules.constraints.lineupSize && !undo && (
          <CopyLastButton gwCode={copyFromGw} mode={mode} onOpen={() => setCopyOpen(true)} />
        )}
        <button
          onClick={advance}
          disabled={!canAdvance}
          className={`tap h-12 w-full rounded-2xl font-poster text-lg
                     transition-transform duration-200 ease-brand active:scale-[.98]
                     disabled:border-0 disabled:bg-night-3 disabled:text-chalk-dim ${
                       ready ? 'bg-gold text-night' : 'border-2 border-gold/60 bg-gold/10 text-gold'}`}
        >
          {ready
            ? t('lineup.picker.lock')
            : nextEmpty
              ? <>{t('lineup.picker.next', { pos: t(POSITION_KEY[nextEmpty.position]) })}
                  <span className="ms-2 font-sans text-[13px] font-bold text-chalk-2">{t(size - filled === 1 ? 'lineup.picker.remainingOne' : 'lineup.picker.remaining', { n: size - filled })}</span></>
              /* ★ U06: מלא אבל לא מוכן — אומרים מה חסר באמת, לא "0 שחקנים". */
              : issues[0]?.code === 'captain_missing'
                ? t('lineup.picker.needCaptain')
                : issues[0]
                  ? t('lineup.picker.fixFirst', { why: formatIssue(issues[0], locale) })
                  : t('lineup.picker.overBudget', { m: over.toFixed(1) })}
        </button>
      </div>

      {/* ---- גיליונות הבקרה ---- */}
      {sheet === 'teams' && (
        <ControlSheet title={t('lineup.picker.coverage')} onClose={() => setSheet(null)}>
          <TeamCoverageGrid coverage={coverage} teamById={teamById} />
        </ControlSheet>
      )}
      {sheet === 'formation' && onFormation && (
        <ControlSheet title={t('lineup.picker.tactics')} onClose={() => setSheet(null)}>
          <FormationPicker
            options={formationsFor(rules.constraints.lineupSize)}
            value={lineup.formation}
            onChange={(f) => { onFormation(f); setSheet(null); }}
          />
        </ControlSheet>
      )}
      {sheet === 'budget' && budget !== undefined && (
        <ControlSheet title={t('lineup.picker.budget')} onClose={() => setSheet(null)}>
          <BudgetDetail budget={budget} spent={spent} filled={filled}
                        size={rules.constraints.lineupSize} />
        </ControlSheet>
      )}

      {acting !== null && (() => {
        const sl = lineup.slots.find((x) => x.slotNo === acting);
        const pl = sl?.playerId ? pool.find((p) => p.id === sl.playerId) : undefined;
        if (!sl || !pl) return null;
        return (
          <PlayerActions
            slot={sl}
            player={pl}
            team={teamById.get(sl.teamId)}
            opponent={opponentLongByTeam?.[sl.teamId] || opponentShortByTeam?.[sl.teamId]}
            pricing={pricing}
            onClose={() => setActing(null)}
            onCaptain={() => { onCaptain(pl.id); setActing(null); }}
            onVice={onVice ? () => { onVice(pl.id); setActing(null); } : undefined}
            onReplace={() => { setActing(null); setGuided(false); setPicking(sl); }}
            onRemove={() => { onClear(sl.slotNo); setActing(null); }}
          />
        );
      })()}

      {copyOpen && copyFromGw && onReplaceDraft && (
        <CopySheet
          gwCode={copyFromGw}
          mode={mode}
          lineup={lineup}
          pool={poolInfo}
          rules={rules}
          budget={budget}
          onClose={() => setCopyOpen(false)}
          onApply={(next) => {
            setUndo(lineup);
            onReplaceDraft(next);
            setCopyOpen(false);
          }}
        />
      )}

      {captainOpen && (
        <CaptainSheet
          lineup={lineup}
          pool={pool}
          teamById={teamById}
          opponentShortByTeam={opponentShortByTeam}
          onClose={() => setCaptainOpen(false)}
          onSelect={(id) => {
            onCaptain(id); setCaptainOpen(false);
            const sl = lineup.slots.find((x) => x.playerId === id);
            if (sl) setLanded({ slotNo: sl.slotNo, id: Date.now() });
          }}
        />
      )}

      {picking && (
        <PlayerSheet
          key={picking.slotNo}
          progress={{ filled, size }}
          slot={picking}
          pool={pool}
          teamById={teamById}
          lineup={lineup}
          rules={rules}
          onClose={() => setPicking(null)}
          onSelect={(p) => {
            onAssign(picking.slotNo, p);
            /* המצב החדש עוד לא חזר מההורה — לכן מדלגים ידנית על המשבצת שמולאה עכשיו */
            const next = guided ? lineup.slots.find((x) => !x.playerId && x.slotNo !== picking.slotNo) ?? null : null;
            const captainNext = guided && !next && !lineup.slots.some((x) => x.isCaptain && x.playerId);
            setLanded({ slotNo: picking.slotNo, id: Date.now() });
            navigator.vibrate?.(12);
            /* ★ הרגע של השחקן: הגיליון נסגר, רואים אותו נוחת במקום שלו, ורק אז נפתחת העמדה הבאה.
                 מי שממהר לוחץ על הכפתור ולא מחכה; מי שביקש פחות תנועה ממשיך מיד. */
            const go = () => { if (next) setPicking(next); else if (captainNext) setCaptainOpen(true); };
            if (!next && !captainNext) { setPicking(null); return; }
            if (reducedMotion()) { setPicking(null); go(); return; }
            setPicking(null);
            clearTimeout(nextStep.current);
            nextStep.current = window.setTimeout(go, 780);
          }}
          opponentShortByTeam={opponentShortByTeam}
          opponentLongByTeam={opponentLongByTeam}
          pricing={pricing}
          remaining={remaining}
          teams={teams}
        />
      )}
    </div>
  );
}

/* ================================================================== */
/* שורת הבקרה                                                          */
/* ================================================================== */

/**
 * ★ שורה אחת, שלושה מספרים, אפס בזבוז.
 *
 * כל צ׳יפ עונה על שאלה אחת שהמשתמש שואל תוך כדי בנייה:
 *   "כמה קבוצות תפסתי?" · "באיזה מערך אני?"
 *
 * התשובה גלויה תמיד; הפירוט נפתח בלחיצה. זה מה שמשחרר את
 * המסך למגרש במקום שלוש רצועות שאף אחת מהן לא נקראת עד הסוף.
 *
 * ★ התקציב **יצא מכאן**, בכוונה.
 *
 * הוא עבר לחלון מרחף מעל המגרש. צ׳יפ שלישי שנקרא "תקציב" נראה
 * בדיוק כמו שני האחרים, והעין מדלגת עליו — בזמן שהתקציב הוא
 * האילוץ היחיד שנוכח בכל לחיצה בדוביד 5.
 */
function ControlBar({
  coverage, filled, size, formation, canChangeFormation, onOpen,
}: {
  coverage: ReturnType<typeof teamCoverage>;
  filled: number;
  size: number;
  formation: string;
  canChangeFormation: boolean;
  onOpen: (sheet: 'teams' | 'formation' | 'budget') => void;
}) {
  const { t } = useI18n();
  const used = coverage.filter((c) => c.filled).length;

  return (
    <div className="relative shrink-0 bg-night px-2.5 py-2">
      <div className="mx-auto flex max-w-3xl items-stretch gap-2">
        <Chip label={t('lineup.picker.teams')} onClick={() => onOpen('teams')}>
          <span className="num" dir="ltr">{used}/{coverage.length}</span>
        </Chip>

        {/*
          ★★ "לא ידעתי שאפשר לשנות טקטיקה." ★★

          הצ׳יפ הקודם הציג `4-3-3` מתחת לתווית "מערך" — כלומר
          **מצב**, לא פעולה. הוא נראה בדיוק כמו הצ׳יפ שלידו
          שמציג מספר, ולכן איש לא ניסה ללחוץ עליו.

          שלושה שינויים, וכל אחד מהם עומד בפני עצמו:
            · "טקטיקה" ולא "מערך" — זו המילה שמשתמש חושב בה.
            · מסגרת זהב + חץ — הצ׳יפ נראה כמו כפתור, לא כמו נתון.
            · "החלף" כתוב במפורש. אפשרות שצריך לגלות היא
              אפשרות שרוב האנשים לא ימצאו.
        */}
        <button
          onClick={() => onOpen('formation')}
          disabled={!canChangeFormation}
          aria-label={t('lineup.picker.tacticsAria', { formation })}
          className="tap flex flex-[1.35] items-center justify-center gap-2 rounded-xl border
                     border-gold/45 bg-gold/10 px-2 py-1.5 text-gold
                     transition-colors duration-200 ease-brand
                     active:bg-gold/20 disabled:border-gold/15 disabled:bg-night-2
                     disabled:text-chalk-dim"
        >
          <span className="flex flex-col items-start leading-none">
            <span className="mb-0.5 text-[11px] font-bold opacity-85">{t('lineup.picker.tactic')}</span>
            <span className="num text-sm font-black leading-tight" dir="ltr">{formation}</span>
          </span>
          {canChangeFormation && (
            <span className="flex items-center gap-0.5">
              <span className="text-[11.5px] font-black">{t('lineup.picker.change')}</span>
              <svg viewBox="0 0 24 24" className="size-3" fill="none" stroke="currentColor"
                   strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M9 6l6 6-6 6" />
              </svg>
            </span>
          )}
        </button>

        <div className="grid shrink-0 place-items-center rounded-xl bg-night-2 px-3">
          <span className="num text-sm font-black text-gold" dir="ltr">{filled}/{size}</span>
        </div>
      </div>
      {/* ★ פס התקדמות: מילוי הטופס נראה במבט, בלי שורה נוספת. */}
      <div className="absolute inset-x-0 bottom-0 h-[3px] bg-gold/15" aria-hidden="true">
        <span className="block h-full bg-gold transition-[width] duration-300 ease-brand" style={{ width: `${(filled / size) * 100}%` }} />
      </div>
    </div>
  );
}

/** משפט עם ערך בתוך <span class=num> — מפצלים סביב {n}. */
function withNum(tpl: string, n: string | number, cls = '') {
  const [a, b = ''] = tpl.split('{n}');
  return <>{a}<span className={`num ${cls}`.trim()} dir="ltr">{n}</span>{b}</>;
}

function Chip({
  label, children, onClick, alert = false,
}: { label: string; children: ReactNode; onClick: () => void; alert?: boolean }) {
  return (
    <button
      onClick={onClick}
      className={[
        'tap flex flex-1 flex-col items-center justify-center rounded-xl px-2 py-1.5',
        'transition-colors duration-200 ease-brand',
        alert ? 'bg-flare/15 text-flare' : 'bg-night-2 text-chalk active:bg-night-3',
      ].join(' ')}
    >
      <span className="mb-0.5 text-[11px] font-bold leading-none text-chalk-dim">{label}</span>
      <span className="text-sm font-black leading-tight">{children}</span>
    </button>
  );
}

/* ================================================================== */
/* חלון התקציב המרחף                                                   */
/* ================================================================== */

/**
 * ★★ למה חלון מרחף ולא עוד שורה במסך ★★
 *
 * בדוביד 5 התקציב אינו "מידע נוסף" — הוא **החוק**. כל בחירה
 * היא שאלה אחת: "אני יכול להרשות לעצמי את זה?" מספר שנמצא
 * ברצועה עליונה עונה על השאלה רק למי שזוכר להרים את העיניים
 * לפני כל לחיצה, וזה לא מה שאנשים עושים.
 *
 * החלון מרחף בפינה התחתונה של המגרש — אותו מקום בדיוק שבו
 * יושבת תיבת המקרא בכרטיס העיתון, ובאותה שפה גרפית: נייר,
 * דיו, מסגרת. הוא חלק מהמגרש, לא ממשק שהודבק עליו.
 *
 * ★ למה דווקא הפינה התחתונה־שמאלית
 *
 * שם אין שחקנים. השוער יושב במרכז התחתון, וקו ההגנה מתחיל
 * גבוה ממנו. בדקנו את כל המערכים המותרים: אף כרטיס לא מגיע
 * לפינה הזו.
 *
 * ★ שלוש שכבות מידע, לפי הסדר שבו הן נחוצות
 *
 *   1. הסכום שנותר — גדול. זו התשובה.
 *   2. פס — כמה מהתקציב כבר הלך. זה ההקשר.
 *   3. "עד X לכל אחד מ-N" — זו ה**החלטה** הבאה, והיא הדבר
 *      היחיד כאן שהמשתמש לא יכול לחשב בראש תוך כדי.
 */
function BudgetHud({
  budget, spent, filled, size, onOpen,
}: {
  budget: number;
  spent: number;
  filled: number;
  size: number;
  onOpen: () => void;
}) {
  const { t } = useI18n();
  const remaining = budget - spent;
  const over = remaining < 0;
  const left = size - filled;
  const perPlayer = left > 0 ? remaining / left : null;
  const pct = Math.max(0, Math.min(100, (spent / budget) * 100));

  return (
    <button
      onClick={onOpen}
      aria-label={t('lineup.picker.budgetAria', { left: remaining.toFixed(1), budget })}
      className="absolute z-10 flex flex-col justify-center rounded-[3px] px-1.5 text-start
                 transition-transform duration-200 ease-brand active:scale-[.97]"
      style={{
        /* ★ המידות מגיעות מ-`lib/formation.ts` ולא נכתבות כאן.
           שם הן נבדקות מול כל מערך ובכל רוחב מגרש — כאן הן רק
           מוצגות. שני מספרים נפרדים היו נפרדים ביום שמישהו
           יגדיל את החלון "רק קצת". */
        insetInlineEnd: HUD_INSET,
        bottom: HUD_INSET,
        height: HUD_H,
        width: `min(${HUD_W_PX}px, ${HUD_W_CQW * 100}cqw)`,
        background: PRESS.card,
        boxShadow: `inset 0 0 0 2px ${over ? PRESS.red : PRESS.ink}, 0 3px 10px -3px rgba(0,0,0,.65)`,
      }}
    >
      <span className="flex items-baseline gap-1 leading-none">
        <span
          className="num text-[17px] font-black"
          dir="ltr"
          style={{ color: over ? PRESS.red : PRESS.ink }}
        >
          {remaining.toFixed(1)}M
        </span>
        <span
          className="text-[8px] font-black"
          style={{ color: over ? PRESS.red : 'rgba(18,16,14,.6)' }}
        >
          {over ? t('lineup.picker.over') : t('lineup.picker.left')}
        </span>
      </span>

      {/* הפס — שני צבעי דיו, בלי גרדיאנט. אותה שפה כמו המגרש. */}
      <span
        className="mt-1 block h-[4px] w-full overflow-hidden"
        style={{ background: 'rgba(18,16,14,.14)', boxShadow: `inset 0 0 0 1px ${PRESS.ink}` }}
        aria-hidden="true"
      >
        <span
          className="block h-full transition-[width] duration-300 ease-brand"
          style={{ width: `${pct}%`, background: over ? PRESS.red : PRESS.ink }}
        />
      </span>

      {/* ★ השורה השלישית היא ה**החלטה** הבאה, ולא עוד מספר:
          כמה מותר להוציא על כל אחד מהשחקנים שנשארו. זה הדבר
          היחיד כאן שהמשתמש לא יכול לחשב בראש תוך כדי בחירה. */}
      <span
        className="mt-0.5 block truncate text-[8px] font-bold leading-none"
        style={{ color: over ? PRESS.red : 'rgba(18,16,14,.66)' }}
      >
        {over
          ? t('lineup.picker.freeUp')
          : perPlayer !== null
            ? withNum(t('lineup.picker.perPlayer'), `${perPlayer.toFixed(1)}M`)
            : withNum(t('lineup.picker.outOf'), `${budget}M`)}
      </span>
    </button>
  );
}

/* ================================================================== */
/* העתקת ההרכב הקודם (H04)                                             */
/* ================================================================== */

const prevCache = new Map<string, Promise<PreviousLoad>>();
function usePrevious(gwCode: string, mode: 'five' | 'full', bump = 0): PreviousLoad | null {
  const [st, setSt] = useState<PreviousLoad | null>(null);
  useEffect(() => {
    let alive = true;
    const key = `${gwCode}|${mode}`;
    if (bump) prevCache.delete(key);
    let p = prevCache.get(key);
    if (!p) { p = fetchPreviousLineup(gwCode, mode); prevCache.set(key, p); }
    void p.then((v) => { if (v.status === 'error') prevCache.delete(key); if (alive) setSt(v); });
    return () => { alive = false; };
  }, [gwCode, mode, bump]);
  return st;
}

/** כפתור משני מעל ה-CTA — רק כשיש מקור. אין מקור → לא מוצג (אין מה ללחוץ). */
function CopyLastButton({ gwCode, mode, onOpen }: { gwCode: string; mode: 'five' | 'full'; onOpen: () => void }) {
  const { t } = useI18n();
  const st = usePrevious(gwCode, mode);
  if (!st || st.status !== 'ready') return null;
  return (
    <button type="button" onClick={onOpen}
            className="tap mb-2 flex w-full items-center justify-center gap-1.5 rounded-xl border border-gold/30 py-2 text-[13.5px] font-black text-gold">
      <span aria-hidden="true">↺</span> {t('copy.cta', { n: st.data.sourceNumber })}
    </button>
  );
}

function CopySheet({
  gwCode, mode, lineup, pool, rules, budget, onClose, onApply,
}: {
  gwCode: string;
  mode: 'five' | 'full';
  lineup: Lineup;
  pool: ReadonlyMap<string, PoolInfo>;
  rules: RuleSet;
  budget?: number;
  onClose: () => void;
  onApply: (l: Lineup) => void;
}) {
  const { t } = useI18n();
  const [bump, setBump] = useState(0);
  const st = usePrevious(gwCode, mode, bump);
  const plan = useMemo(() => (st?.status === 'ready'
    ? planCopy(st.data, { lineupId: lineup.lineupId, userId: lineup.userId, gameweekId: lineup.gameweekId,
                          currentFormation: lineup.formation }, pool, rules, budget)
    : null), [st, lineup.lineupId, lineup.userId, lineup.gameweekId, lineup.formation, pool, rules, budget]);
  const existing = lineup.slots.filter((s) => s.playerId).length;
  useEffect(() => {
    if (plan) track('previous_lineup_previewed', { league_code: selectedLeague(), mode, kept: plan.kept, needs: plan.needs.length });
  }, [plan, mode]);

  const needText = (n: ReturnType<typeof planCopy>['needs'][number]) => {
    switch (n.reason) {
      case 'gone': return t('copy.need.gone');
      case 'position': return t('copy.need.position', { name: n.name ?? '' });
      case 'club': return t('copy.need.club', { names: n.detail ?? '' });
      case 'captain': return t('copy.need.captain');
      case 'vice': return t('copy.need.vice');
      case 'budget': return t('copy.need.budget', { m: n.detail ?? '' });
      case 'formation': return t('copy.need.formation', { f: n.detail ?? '' });
    }
  };

  return (
    <ControlSheet title={t('copy.title')} onClose={onClose}>
      <div className="px-4">
        {!st && <p className="text-[14px] text-chalk-dim">…</p>}
        {st?.status === 'none' && <p className="text-[14px] text-chalk-dim">{t('copy.none')}</p>}
        {st?.status === 'error' && (
          <p className="flex items-center gap-2 text-[14px] text-amber-300" role="alert">
            {t('copy.error')}
            <button type="button" onClick={() => setBump((n) => n + 1)} className="tap rounded-full border border-gold/40 px-3 py-1 text-[12.5px] font-black text-gold">
              {t('copy.retry')}
            </button>
          </p>
        )}
        {st?.status === 'ready' && plan && (
          <>
            <p className="text-[14px] font-bold text-chalk">{t('copy.source', { n: st.data.sourceNumber })}</p>
            <p className="mt-0.5 text-[14px] text-chalk-2">
              {t('copy.kept', { k: plan.kept, x: plan.size - plan.kept })}
            </p>
            {(plan.needs.length > 0 || plan.warnings.length > 0) && (
              <ul className="mt-2 space-y-1 text-[13px]">
                {plan.needs.map((n, i) => <li key={`n${i}`} className="text-amber-300">• <bdi>{needText(n)}</bdi></li>)}
                {plan.warnings.map((w) => (
                  <li key={`w${w.playerId}`} className="text-chalk-dim">• <bdi>{t('copy.warn', { name: w.name, status: t(w.status === 'injured' ? 'copy.injured' : 'copy.suspended') })}</bdi></li>
                ))}
              </ul>
            )}
            {existing > 0 && <p className="mt-2 text-[13px] font-bold text-flare">{t('copy.replaceWarn', { n: existing })}</p>}
            <div className="mt-3 grid grid-cols-2 gap-2 pb-1">
              <button type="button" onClick={onClose} className="tap min-h-[48px] rounded-2xl border border-gold/25 text-[14px] font-bold text-chalk">
                {t('copy.cancel')}
              </button>
              <button type="button"
                      onClick={() => { track('previous_lineup_applied', { league_code: selectedLeague(), mode, kept: plan.kept, needs: plan.needs.length }); onApply(plan.lineup); }}
                      className="tap min-h-[48px] rounded-2xl bg-gold text-[14px] font-black text-night">
                {t('copy.apply')}
              </button>
            </div>
          </>
        )}
      </div>
    </ControlSheet>
  );
}

/* ================================================================== */
/* גיליון בקרה                                                         */
/* ================================================================== */

/** גיליון תחתון קצר. נסגר בלחיצה מחוץ אליו או ב-Escape. */
function ControlSheet({
  title, onClose, children,
}: { title: string; onClose: () => void; children: ReactNode }) {
  const { t } = useI18n();
  /* ★ H03: פוקוס נכנס, נשאר, חוזר לפותח; Escape סוגר */
  const ref = useDialog<HTMLDivElement>(onClose);

  return (
    <div
      className="fixed inset-0 z-sheet flex items-end bg-night/70 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={ref}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[70dvh] w-full overflow-y-auto rounded-t-3xl bg-night-2 pb-[env(safe-area-inset-bottom)]
                   outline-none motion-safe:animate-slideUp lg:mx-auto lg:mb-8 lg:max-w-lg lg:rounded-3xl"
      >
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-chalk/25" />
        <div className="flex items-start justify-between gap-2 px-4 pb-1 pt-3">
          <h2 className="min-w-0 font-press text-[17px] font-black leading-tight"><bdi>{title}</bdi></h2>
          <button type="button" onClick={onClose}
                  className="tap shrink-0 rounded-full px-3 py-1 text-[13px] font-bold text-chalk-dim">
            {t('round.close')}
          </button>
        </div>
        <div className="pb-4">{children}</div>
      </div>
    </div>
  );
}

/** רשת כיסוי הקבוצות — בגיליון, לא ברצועה שגוזלת גובה. */
function TeamCoverageGrid({
  coverage, teamById,
}: {
  coverage: ReturnType<typeof teamCoverage>;
  teamById: Map<string, TeamMeta>;
}) {
  return (
    <ul className="grid grid-cols-4 gap-2 px-4 sm:grid-cols-7">
      {coverage.map((c) => {
        const meta = teamById.get(c.teamId);
        return (
          <li
            key={c.teamId}
            title={meta?.name}
            className={[
              'flex flex-col items-center gap-1 rounded-xl px-1 py-2 text-center',
              c.filled ? 'bg-gold/15 ring-1 ring-inset ring-gold/40' : 'bg-night-3 opacity-60',
            ].join(' ')}
          >
            <TeamCrest teamId={c.teamId} short={meta?.short} size={26} />
            <span className={`text-[10px] font-bold ${c.filled ? 'text-gold' : 'text-chalk-dim'}`}>
              {meta?.short ?? c.teamId}
            </span>
          </li>
        );
      })}
    </ul>
  );
}

/** פירוט התקציב. הצ׳יפ מראה את המספר; כאן ההסבר. */
function BudgetDetail({
  budget, spent, filled, size,
}: { budget: number; spent: number; filled: number; size: number }) {
  const { t } = useI18n();
  const remaining = budget - spent;
  const over = remaining < 0;
  const left = size - filled;
  const perPlayer = left > 0 ? remaining / left : null;

  return (
    <div className="px-4">
      <div className="mb-2 h-2 overflow-hidden rounded-full bg-night-3">
        <div
          className={`h-full rounded-full transition-[width] duration-300 ease-brand ${
            over ? 'bg-flare' : 'bg-gold'
          }`}
          style={{ width: `${Math.max(0, Math.min(100, (spent / budget) * 100))}%` }}
        />
      </div>
      <dl className="space-y-1.5 text-sm">
        <Row label={t('lineup.picker.budget')} value={`${budget}M€`} />
        <Row label={t('lineup.picker.spent')} value={`${spent.toFixed(1)}M€`} />
        <Row label={over ? t('lineup.picker.over') : t('lineup.picker.left')} value={`${remaining.toFixed(1)}M€`} accent={over} />
        {perPlayer !== null && !over && (
          <Row
            label={t('lineup.picker.perRemaining', { left })}
            value={`${perPlayer.toFixed(1)}M€`}
          />
        )}
      </dl>
    </div>
  );
}

function Row({ label, value, accent = false }: { label: string; value: string; accent?: boolean }) {
  return (
    <div className="flex items-baseline justify-between gap-3">
      <dt className="text-chalk-dim">{label}</dt>
      <dd className={`num font-black ${accent ? 'text-flare' : 'text-chalk'}`} dir="ltr">{value}</dd>
    </div>
  );
}

/* ================================================================== */
/* משבצת שחקן                                                          */
/* ================================================================== */

/**
 * כרטיס שחקן על המגרש.
 *
 * ★ הכרטיס לא קובע את רוחבו — המגרש קובע.
 *
 * `w-full` בתוך משבצת שרוחבה `clamp(...)` הוא מה שמונע את הבאג
 * המקורי. קודם היה כאן חולצה בגודל קבוע 56 פיקסלים ולוחית שם
 * ברוחב 92, וברגע שהשורה הכילה יותר משלושה שחקנים הם נדחסו
 * זה על זה. עכשיו הכל יחסי, וגודל הסמל נגזר באחוזים.
 *
 * ★ סמל המועדון ולא חולצה
 *
 * הברִיף ביקש סמלים אמיתיים, מאותו מקור כמו אופסיידס.
 * לכל קבוצה יש סמל מספריית היקום; `TeamCrest` נופל לחולצה רק אם הקובץ לא נטען.
 */
function SlotCard({
  slot, player, team, pricing, opponent, landed, onPick, onOpen,
}: {
  slot: LineupSlot;
  player?: PoolPlayer;
  team?: TeamMeta;
  pricing?: boolean;
  /** ★ U07: היריבה במחזור ("MHA (H)") — נשארת גלויה גם אחרי הבחירה. */
  opponent?: string;
  /** נחת זה עתה: מפתח חדש = הנחיתה מתנגנת פעם אחת. */
  landed?: number;
  onPick: () => void;
  /** ★ לחיצה על שחקן שנבחר → גיליון פעולות (קפטן, סגן, החלפה, הסרה). */
  onOpen: () => void;
}) {
  const { t } = useI18n();
  if (!player) {
    /* ★ משבצת ריקה — אותה דמות, במתאר מקווקו.
       חולצה ריקה ודמות ריקה הן שתי שפות; הדמות היא זו שאומרת
       "כאן חסר שחקן" ולא "כאן חסר פריט". */
    return (
      <button
        onClick={onPick}
        aria-label={t('lineup.picker.add', { pos: t(POSITION_KEY[slot.position]) })}
        className="tap flex w-full flex-col items-center gap-1
                   transition-transform duration-200 ease-brand active:scale-95"
      >
        <span className="relative grid w-[74%] max-w-[52px] place-items-center">
          <Footballer ghost position={slot.position} />
          <span className="absolute text-lg font-black leading-none" style={{ color: PRESS.ink }}>
            +
          </span>
        </span>
        <span
          className="w-full truncate rounded-[2px] border border-dashed px-1 py-0.5
                     text-center text-[10.5px] font-black leading-[1.25]"
          style={{ borderColor: 'rgba(18,16,14,.45)', background: 'rgba(239,243,230,.86)', color: PRESS.ink }}
        >
          {t(POSITION_KEY[slot.position])}
        </span>
      </button>
    );
  }

  const cap = !!slot.isCaptain;
  const vice = !!slot.isVice;
  const price = pricing && player.price !== undefined ? player.price : undefined;

  return (
    <div className="group relative flex w-full flex-col items-center gap-1">
      {/*
        ★★ הדמות המצוירת, ולא סמל המועדון ★★

        הסמל אומר "איזו קבוצה". הדמות אומרת "**שחקן** מהקבוצה
        הזו" — וזה ההבדל בין רשימת לוגואים לבין הרכב שעומד על
        הדשא. זו גם אותה דמות בדיוק שמופיעה בכרטיס השיתוף
        ובאיור של הלובי, ולכן שלושת המסכים נקראים כמוצר אחד.

        הסמל לא נעלם: הוא ירד לתג קטן בפינה, שם הוא עדיין עונה
        על "מאיזו קבוצה" במבט.
      */}
      <button
        onClick={onOpen}
        aria-label={t('lineup.picker.actionsFor', { name: player.nameShort })}
        className="tap-none relative grid w-[86%] max-w-[62px] place-items-center"
      >
        {landed !== undefined && <Landing key={landed} colour={slot.position === 'GK' ? PRESS.mark : teamColor(slot.teamId).primary} />}
        <span key={landed ?? 'still'} className={`relative grid w-full place-items-center ${landed !== undefined ? 'pick-land' : ''}`}>
          <Footballer
            teamId={slot.teamId}
            position={slot.position}
            captain={cap}
            vice={vice}
          />
        </span>
        <span
          className="absolute bottom-[14%] grid size-[36%] max-w-[20px] place-items-center
                     rounded-full"
          style={{ insetInlineEnd: '0%', background: PRESS.card, boxShadow: `0 0 0 1.4px ${PRESS.ink}` }}
        >
          <TeamCrest teamId={slot.teamId} short={team?.short} size="fluid" />
        </span>

        {/* ★ היריבה בראש הדמות — בלי שורה נוספת, כדי שהמגרש לא יתכווץ. */}
        {opponent && (
          <bdi
            className="absolute top-[3%] z-20 max-w-[150%] truncate rounded-[2px] px-[4px] text-[9px] font-black leading-[1.4] shadow-[0_1px_3px_rgba(0,0,0,.5)]"
            style={{ background: PRESS.ink, color: PRESS.paper }}
            title={opponent}
          >
            {opponent}
          </bdi>
        )}

        {/* ★ המחיר יושב על הדמות ולא בשורה משלו.
            שורה שלישית הייתה מוסיפה 17 פיקסלים לכל כרטיס, וזה
            מכריח את כל המגרש להתכווץ — ראו `CARD_ASPECT`. */}
        {price !== undefined && (
          /* המיקום על עטיפה בלי `.num`: `.num` מכריח ltr, ואז ה-start היה תמיד שמאל — והמחיר ישב על הסמל */
          <span className="absolute bottom-[14%] flex" style={{ insetInlineStart: '0%' }}>
            <span className="num rounded-[2px] px-[3px] text-[10px] font-black leading-[1.4]"
                  style={{ background: PRESS.ink, color: PRESS.mark }}>{price}</span>
          </span>
        )}
      </button>

      {/* לוחית שם — נייר עם קו מתאר, כמו כותרת קטנה בעיתון */}
      <button
        type="button"
        key={`n${landed ?? ''}`}
        onClick={onOpen}
        tabIndex={-1}
        aria-hidden="true"
        className={`${landed !== undefined ? 'pick-name ' : ''}w-full truncate rounded-[2px] px-1 py-px text-center text-[10.5px]
                   font-black leading-[1.3]`}
        /* ★ קפטן וסגן נקראים בלוחית: אדום עם C, כחול עם V. המספר בעיגול ירד — הוא הוסתר מאחורי שם היריבה. */
        style={{
          background: cap ? PRESS.red : vice ? '#2F6FA8' : PRESS.paper,
          color: cap || vice ? '#fff' : PRESS.ink,
          boxShadow: `0 0 0 1.4px ${PRESS.ink}`,
        }}
      >
        {(cap || vice) && <span className="me-1">{cap ? 'C' : 'V'}</span>}<bdi>{player.nameShort}</bdi>
      </button>

      {/*
        ★★ קפטן / סגן / הסרה — בגיליון, לא בשורה מתחת לכרטיס ★★

        שורת C·V·✕ הגדילה כל כרטיס ב-20px. בטלפון נמוך השורות התנגשו:
        הכפתורים של ההגנה ישבו מעל השוער, ולחיצה על השוער (או על ה-C
        שלו) פגעה בשחקן הגנה. עכשיו הכרטיס קצר, וכל לחיצה עליו פותחת
        גיליון פעולות עם כפתורים בגודל אגודל. הסימון (C/V) נשאר על הדמות.
      */}
    </div>
  );
}

/** הדשא מגיב: גל בצבע הקבוצה ושמונה גבעולים שנזרקים מתחת לרגליים. קישוט בלבד. */
function Landing({ colour }: { colour: string }) {
  return (
    <span aria-hidden="true" className="pointer-events-none absolute inset-0 motion-reduce:hidden">
      <span className="pick-wave" style={{ borderColor: colour }} />
      <span className="pick-wave pick-wave-2" style={{ borderColor: PRESS.paper }} />
      {[-64, -44, -24, -8, 8, 24, 44, 64].map((a, i) => (
        <span key={a} className="pick-blade" style={{ '--a': `${a}deg`, '--d': `${170 + (i % 3) * 18}ms`, background: i % 2 ? colour : PRESS.paper } as CSSProperties} />
      ))}
    </span>
  );
}

/**
 * ★ פעולות על שחקן שנבחר — גיליון תחתון עם כפתורים בגודל אגודל.
 *   מחליף את שורת C·V·✕ הזעירה שישבה מתחת לכל כרטיס ונדרסה בטלפונים נמוכים.
 */
function PlayerActions({
  slot, player, team, opponent, pricing, onClose, onCaptain, onVice, onReplace, onRemove,
}: {
  slot: LineupSlot;
  player: PoolPlayer;
  team?: TeamMeta;
  opponent?: string;
  pricing?: boolean;
  onClose: () => void;
  onCaptain: () => void;
  onVice?: () => void;
  onReplace: () => void;
  onRemove: () => void;
}) {
  const { t } = useI18n();
  const cap = !!slot.isCaptain;
  const vice = !!slot.isVice;
  return (
    <ControlSheet title={player.name} onClose={onClose}>
      <div className="px-4">
        <p className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[13px] text-chalk-dim">
          <span className="flex items-center gap-1.5">
            <TeamCrest teamId={slot.teamId} short={team?.short} size={20} />
            <bdi className="font-bold text-chalk-2">{team?.name}</bdi>
          </span>
          <span>· {t(POSITION_KEY[slot.position])}</span>
          {pricing && player.price !== undefined && <span className="num text-gold" dir="ltr">· {player.price}M€</span>}
        </p>
        {opponent && <p className="mt-1 text-[14px] font-bold text-chalk-2"><bdi>{t('lineup.picker.vs', { opp: opponent })}</bdi></p>}

        <div className="mt-3 grid grid-cols-2 gap-2">
          <button
            type="button"
            onClick={onCaptain}
            aria-pressed={cap}
            className={`tap flex min-h-[52px] items-center justify-center gap-2 rounded-2xl font-black ${
              cap ? 'bg-flare text-white' : 'bg-gold text-night'}`}
          >
            <span className="grid size-6 place-items-center rounded-full bg-black/20 text-[12px]">C</span>
            {cap ? t('lineup.picker.removeCaptain') : t('lineup.picker.makeCaptain')}
          </button>
          {onVice ? (
            <button
              type="button"
              onClick={onVice}
              disabled={cap}
              aria-pressed={vice}
              className={`tap flex min-h-[52px] items-center justify-center gap-2 rounded-2xl font-black disabled:opacity-35 ${
                vice ? 'bg-tekhelet text-white' : 'border border-gold/35 text-chalk'}`}
            >
              <span className="grid size-6 place-items-center rounded-full bg-black/20 text-[12px]">V</span>
              {vice ? t('lineup.picker.removeVice') : t('lineup.picker.makeVice')}
            </button>
          ) : <span />}
          <button
            type="button"
            onClick={onReplace}
            className="tap min-h-[48px] rounded-2xl border border-gold/25 text-[13.5px] font-bold text-chalk"
          >
            {t('lineup.picker.replace')}
          </button>
          <button
            type="button"
            onClick={onRemove}
            className="tap min-h-[48px] rounded-2xl border border-flare/40 text-[13.5px] font-bold text-flare"
          >
            {t('lineup.picker.removePlayer')}
          </button>
        </div>
      </div>
    </ControlSheet>
  );
}

/** ★ בחירת קפטן כשלב בטופס: כל ההרכב ברשימה, לחיצה אחת. קודם צריך היה לנחש שלוחצים על שחקן במגרש. */
function CaptainSheet({
  lineup, pool, teamById, opponentShortByTeam, onClose, onSelect,
}: {
  lineup: Lineup;
  pool: PoolPlayer[];
  teamById: Map<string, TeamMeta>;
  opponentShortByTeam?: Record<string, string>;
  onClose: () => void;
  onSelect: (playerId: string) => void;
}) {
  const { t } = useI18n();
  /* מההתקפה אחורה — שם נמצאים רוב הקפטנים */
  const rows = [...lineup.slots].reverse().flatMap((s) => {
    const p = s.playerId ? pool.find((x) => x.id === s.playerId) : undefined;
    return p ? [{ s, p }] : [];
  });
  return (
    <ControlSheet title={t('lineup.picker.whoCaptain')} onClose={onClose}>
      <ul className="px-2">
        {rows.map(({ s, p }) => {
          const opp = opponentShortByTeam?.[s.teamId];
          return (
            <li key={s.slotNo}>
              <button type="button" onClick={() => onSelect(p.id)}
                      className="tap flex min-h-[54px] w-full items-center gap-3 rounded-xl px-2 text-start active:bg-night-3">
                <TeamCrest teamId={s.teamId} short={teamById.get(s.teamId)?.short} size={30} className="shrink-0" />
                <span className="min-w-0 flex-1">
                  <bdi className="block truncate text-[15.5px] font-black">{p.name}</bdi>
                  <span className="block truncate text-[12.5px] text-chalk-dim">
                    {t(POSITION_KEY[s.position])}{opp && <> · <bdi>{t('lineup.picker.vs', { opp })}</bdi></>}
                  </span>
                </span>
                <span aria-hidden="true" className="grid size-8 shrink-0 place-items-center rounded-full border border-gold/50 text-[13px] font-black text-gold">C</span>
              </button>
            </li>
          );
        })}
      </ul>
    </ControlSheet>
  );
}

/* ================================================================== */
/* גיליון בחירת שחקן                                                   */
/* ================================================================== */

function PlayerSheet({
  slot, pool, teamById, teams, lineup, rules, onClose, onSelect,
  opponentShortByTeam, opponentLongByTeam, pricing, remaining, progress,
}: {
  progress: { filled: number; size: number };
  slot: LineupSlot;
  pool: PoolPlayer[];
  teamById: Map<string, TeamMeta>;
  teams: TeamMeta[];
  lineup: Lineup;
  rules: RuleSet;
  onClose: () => void;
  onSelect: (p: PoolPlayer) => void;
  opponentShortByTeam?: Record<string, string>;
  opponentLongByTeam?: Record<string, string>;
  pricing?: boolean;
  /** תקציב פנוי. undefined = אין אילוץ תקציב במצב הזה. */
  remaining?: number;
}) {
  const { t, locale } = useI18n();
  const dialogRef = useDialog<HTMLDivElement>(onClose);
  const [query, setQuery] = useState('');
  /**
   * ★ שתי דרכים למצוא שחקן, ושתיהן לגיטימיות:
   *   'players' — הרשימה השטוחה, ממוינת לפי שווי. מהיר למי שיודע.
   *   'teams'   — קודם בוחרים קבוצה, אחר כך שחקן. טבעי למי שחושב
   *               "מי מנצח השבוע" ורק אז "מי משם".
   * הברִיף מבקש את השנייה ל-11 ומדגיש: לשמור את הראשונה כחלופה — ולכן
   * ב-11 (בלי מחירים) נפתחים בקבוצות, וב-5 ברשימה לפי שווי.
   */
  const [browse, setBrowse] = useState<'players' | 'teams'>(pricing ? 'players' : 'teams');
  const [showOut, setShowOut] = useState(false);
  const [openTeam, setOpenTeam] = useState<string | null>(null);

  const nameOf = useMemo(
    () => new Map(pool.map((p) => [p.id, p.nameShort])),
    [pool],
  );

  /* ★ U05/M10: החלפה במשבצת מלאה — השחקן שיוצא משחרר את המחיר ואת המועדון
     שלו **לפני** הבדיקה. בלי זה אי אפשר היה להחליף שחקן בחבר לאותה קבוצה,
     או בשחקן יקר ממנו ב-1M כשיש 1M פנוי. */
  const outgoingPrice = slot.playerId ? (pool.find((p) => p.id === slot.playerId)?.price ?? 0) : 0;
  const budgetForSlot = remaining !== undefined ? remaining + outgoingPrice : undefined;
  const lineupWithout = useMemo<Lineup>(() => ({
    ...lineup,
    slots: lineup.slots.map((s) => (s.slotNo === slot.slotNo
      ? { ...s, playerId: '', teamId: '', isCaptain: false, isVice: false } : s)),
  }), [lineup, slot.slotNo]);

  const candidates = useMemo(() => {
    const q = normSearch(query);
    return pool
      .filter((p) => p.position === slot.position)
      .filter((p) => (browse === 'teams' && openTeam ? p.teamId === openTeam : true))
      .filter((p) => {
        if (!q) return true;
        const team = teamById.get(p.teamId);
        return matchesPlayer(p.id, p.name, q) || normSearch(team?.name ?? '').includes(q);
      })
      // ★ החסימה מגיעה מ-teamBlock, שמחזיר גם *מי* תופס את הקבוצה —
      //   כדי שנוכל לומר "כבר בחרת את אצילי" ולא רק להאפיר בלי הסבר.
      .map((p) => {
        const block = p.id === slot.playerId
          ? { blocked: true as const, occupiedBy: p.id, reasonHe: '', reasonEn: '', reasonEl: '' }
          : teamBlock(lineupWithout, p.teamId, rules);
        // ★ "יקר מדי" הוא חסימה נפרדת מ"קבוצה תפוסה", ומוצגת אחרת.
        //   מיזוג השתיים היה מסתיר מהמשתמש מה בדיוק הבעיה.
        const tooExpensive =
          budgetForSlot !== undefined && p.price !== undefined && p.price > budgetForSlot + 1e-9;
        return { p, block, tooExpensive };
      })
      // חסומים יורדים לסוף אבל לא נעלמים: משתמש צריך להבין למה, לא לחפש
      .sort((a, b) => {
        const aOut = Number(a.block.blocked || a.tooExpensive);
        const bOut = Number(b.block.blocked || b.tooExpensive);
        if (aOut !== bOut) return aOut - bOut;
        // ★ הברִיף: מיון לפי שווי, מהגבוה לנמוך. לא לפי קבוצה.
        //   השווי הוא הסיגנל החזק ביותר שיש למשתמש על איכות שחקן,
        //   ולכן הוא ברירת המחדל — לא שם וגם לא סדר אלפביתי.
        if (pricing) {
          const d = (b.p.price ?? 0) - (a.p.price ?? 0);
          if (d !== 0) return d;
        }
        const f = (b.p.form ?? 0) - (a.p.form ?? 0);
        if (f !== 0) return f;
        // שובר שוויון קבוע — הרשימה לא "רוקדת" בין פתיחות.
        return a.p.id.localeCompare(b.p.id);
      });
  }, [pool, slot.position, slot.playerId, query, lineupWithout, rules, teamById, pricing, budgetForSlot, browse, openTeam]);

  const available = candidates.filter((c) => !c.block.blocked && !c.tooExpensive).length;
  const out = candidates.length - available;
  /* ★ מי שאי אפשר לבחור מקופל מתחת לרשימה. בחיפוש או בתוך קבוצה הוא נפתח לבד — שם שואלים "למה לא". */
  const expanded = showOut || !!query.trim() || !!openTeam;
  const shown = expanded ? candidates : candidates.slice(0, available);
  /** חיפוש מנצח את רשת הקבוצות: מי שמקליד שם רוצה שחקן, לא קבוצה. */
  const gridOpen = browse === 'teams' && !openTeam && !query.trim();

  return (
    <div
      className="fixed inset-0 z-sheet flex items-end bg-night/70 backdrop-blur-sm"
      onClick={onClose}
      role="presentation"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('lineup.picker.pick', { pos: t(POSITION_KEY[slot.position]) })}
        onClick={(e) => e.stopPropagation()}
        className="max-h-[86dvh] w-full overflow-hidden rounded-t-3xl bg-night-2
                   pb-[env(safe-area-inset-bottom)] motion-safe:animate-slideUp
                   lg:mx-auto lg:mb-8 lg:max-w-lg lg:rounded-3xl"
      >
        <div className="mx-auto mt-2 h-1 w-10 rounded-full bg-chalk/25" />

        <div className="px-4 py-3">
          <div className="flex items-center justify-between">
            <h2 className="flex items-baseline gap-2 font-press text-lg font-black">
              {t('lineup.picker.pick', { pos: t(POSITION_KEY[slot.position]) })}
              <span className="num text-[13px] text-gold" dir="ltr">{progress.filled}/{progress.size}</span>
            </h2>
            <span className="flex items-center gap-2 text-[12px] text-chalk-dim">
              <span><span dir="ltr" className="num">{available}</span> {t('lineup.picker.available')}</span>
              <button type="button" onClick={onClose}
                      className="tap rounded-full px-2.5 py-1 text-[13px] font-bold text-chalk-dim">
                {t('round.close')}
              </button>
            </span>
          </div>

          <p className="mt-1 text-[12px] text-chalk-dim">
            {t('lineup.picker.oneTeamNote')}
            {remaining !== undefined && (
              <>
                {' '}{withNum(t('lineup.picker.leftM'), `${(budgetForSlot ?? remaining).toFixed(1)}M€`, 'text-gold')}
              </>
            )}
          </p>

          {/* ★ שתי דרכי חיפוש. ברירת המחדל היא הרשימה — היא מהירה
              יותר. "לפי קבוצה" קיימת למי שחושב קודם על המשחקים. */}
          <div className="mt-3 flex gap-1 rounded-full bg-night p-1">
            {([
              ['players', t('lineup.picker.byPlayer')],
              ['teams', t('lineup.picker.byTeam')],
            ] as const).map(([id, label]) => (
              <button
                key={id}
                onClick={() => { setBrowse(id); setOpenTeam(null); }}
                className={`tap flex-1 rounded-full py-1.5 text-[13px] font-black
                            transition-colors duration-200 ease-brand ${
                              browse === id ? 'bg-gold text-night' : 'text-chalk-dim'
                            }`}
              >
                {label}
              </button>
            ))}
          </div>

          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('lineup.picker.search')}
            inputMode="search"
            enterKeyHint="search"
            autoComplete="off"
            className="tap mt-3 w-full rounded-full bg-night px-4 text-start text-chalk
                       placeholder:text-chalk-dim focus:outline-none focus:ring-2 focus:ring-gold"
          />
        </div>

        {/* ---- בחירת קבוצה ---- */}
        {gridOpen ? (
          <TeamGrid
            teams={teams}
            pool={pool}
            position={slot.position}
            lineup={lineup}
            rules={rules}
            opponentShortByTeam={opponentShortByTeam}
            onPick={setOpenTeam}
          />
        ) : (
        <>
        {browse === 'teams' && openTeam && (
          <button
            onClick={() => setOpenTeam(null)}
            className="tap mx-4 mb-2 flex items-center gap-1.5 rounded-full bg-night px-3 py-1.5
                       text-xs font-black text-chalk-dim"
          >
            <span aria-hidden className="ltr:rotate-180">→</span> {t('lineup.picker.allTeams')}
            <span className="text-chalk">· {teamById.get(openTeam)?.name}</span>
          </button>
        )}
        <ul className="max-h-[60dvh] overflow-y-auto overscroll-contain px-2 pb-4">
          {available === 0 && (
            <li className="px-3 py-4 text-center text-[13px] text-chalk-dim">{t('lineup.picker.noneFit')}</li>
          )}
          {shown.map(({ p, block, tooExpensive }) => {
            const team = teamById.get(p.teamId);
            const occupant = block.occupiedBy ? nameOf.get(block.occupiedBy) : undefined;
            return (
              <li key={p.id}>
                <button
                  disabled={block.blocked || tooExpensive}
                  onClick={() => onSelect(p)}
                  aria-disabled={block.blocked || tooExpensive}
                  className={[
                    'tap flex min-h-[56px] w-full items-center gap-3 rounded-xl px-2 py-1.5 text-start',
                    'transition-colors duration-200 ease-brand',
                    block.blocked
                      // ★ האפרה + קו חוצה: ברור מיד שאי אפשר, ולמה
                      ? 'cursor-not-allowed opacity-45 grayscale'
                      : tooExpensive
                        // יקר מדי הוא מצב אחר: השחקן זמין, התקציב לא.
                        // לכן מעומעם אך לא אפור — ההבדל מכוון.
                        ? 'cursor-not-allowed opacity-55'
                        : 'active:bg-night-3',
                  ].join(' ')}
                >
                  {/* ★★ הסמל, ולא ריבוע אפור. ★★
                      קודם כאן ישב ריבוע 32px בצבע `bg-night-3` עם
                      הקיצור בגודל 10px. שתי תקלות באחד: הצבע לא
                      אמר כלום (במשחק פנטזי סורקים צבעים, לא
                      קוראים), והרוחב חתך את הקיצורים החדשים —
                      `מ.נתניה` הפך ל-`מ.נת…`. */}
                  <TeamCrest
                    teamId={p.teamId}
                    short={team?.short}
                    size={34}
                    className="shrink-0"
                  />

                  <span className="min-w-0 flex-1">
                    {/* שורה 1: השם, ולידו תג הקבוצה בצבעי המועדון. */}
                    <span className="flex items-center gap-1.5">
                      <bdi className={[
                        'min-w-0 flex-1 truncate text-[15.5px] font-black',
                        block.blocked ? 'line-through decoration-flare/70' : '',
                      ].join(' ')}>
                        {p.name}
                      </bdi>
                      {!openTeam && (
                        <TeamTag
                          teamId={p.teamId}
                          short={team?.short}
                          name={team?.name}
                          size="xs"
                          muted={block.blocked}
                        />
                      )}
                    </span>

                    {/* ★ שורה 2 היא **סיבה**, לא חזרה על שם הקבוצה.
                        קודם היא פתחה ב-`team?.name` בכל מצב, ולכן
                        השם הופיע פעמיים בכל שורה ודחק את המידע
                        שבאמת מבדיל — נגד מי משחקים, ולמה חסום. */}
                    <span className="mt-0.5 block truncate text-[12.5px] text-chalk-dim">
                      {p.status && !block.blocked && (
                        <span className="me-1.5 rounded-sm bg-flare/15 px-1 py-[1px] text-[10px] font-black uppercase text-flare">
                          {t(p.status === 'injured' ? 'board.status.injured' : 'board.status.suspended')}
                        </span>
                      )}
                      {block.blocked
                        ? occupant
                          ? t('lineup.picker.alreadyPicked', { name: occupant })
                          : (locale === 'he' ? block.reasonHe : locale === 'el' ? block.reasonEl : block.reasonEn)
                        : tooExpensive
                          ? t('lineup.picker.short', { n: ((p.price ?? 0) - (budgetForSlot ?? 0)).toFixed(1) })
                          : (opponentLongByTeam?.[p.teamId] || opponentShortByTeam?.[p.teamId])
                            ? t('lineup.picker.vs', { opp: opponentLongByTeam?.[p.teamId] || opponentShortByTeam![p.teamId] })
                            : team?.name}
                    </span>
                  </span>
                  {block.blocked ? (
                    <span aria-hidden className="text-sm text-flare">✕</span>
                  ) : pricing && p.price !== undefined ? (
                    <span
                      dir="ltr"
                      className={[
                        'num min-w-[48px] shrink-0 rounded-lg px-2 py-1.5 text-center text-[13px] font-bold',
                        tooExpensive ? 'bg-flare/15 text-flare' : 'bg-gold/15 text-gold',
                      ].join(' ')}
                    >
                      {p.price}M€
                    </span>
                  ) : p.form !== undefined ? (
                    <span dir="ltr" className="num text-sm text-gold">{p.form.toFixed(1)}</span>
                  ) : null}
                </button>
              </li>
            );
          })}
          {out > 0 && !expanded && (
            <li className="px-2 pt-2">
              <button type="button" onClick={() => setShowOut(true)}
                      className="tap w-full rounded-xl border border-gold/20 text-[13px] font-bold text-chalk-2">
                {t('lineup.picker.showOut', { n: out })}
              </button>
            </li>
          )}
        </ul>
        </>
        )}
      </div>
    </div>
  );
}

/* ================================================================== */
/* בחירה לפי קבוצה                                                     */
/* ================================================================== */

/**
 * ★ הברִיף ביקש "כרטיסי קבוצה מבוססי לוגו": הסמל במרכז, השם, היריבה,
 *   ופס בצבע המועדון. אריחי צבע מלאים הפכו את הרשת לשלט, והסמל לא נראה.
 *
 * קבוצה שכבר תפוסה בהרכב מוצגת נעולה בסוף, לא נעלמת — אותו עיקרון
 * שמנחה את רשימת השחקנים.
 */
function TeamGrid({
  teams, pool, position, lineup, rules, opponentShortByTeam, onPick,
}: {
  teams: TeamMeta[];
  pool: PoolPlayer[];
  position: Position;
  lineup: Lineup;
  rules: RuleSet;
  opponentShortByTeam?: Record<string, string>;
  onPick: (teamId: string) => void;
}) {
  const { t: tt } = useI18n();
  const counts = useMemo(() => {
    const m = new Map<string, number>();
    for (const p of pool) {
      if (p.position === position) m.set(p.teamId, (m.get(p.teamId) ?? 0) + 1);
    }
    return m;
  }, [pool, position]);

  const rows = teams
    .map((t) => ({ t, out: teamBlock(lineup, t.id, rules).blocked, n: counts.get(t.id) ?? 0 }))
    .sort((a, b) => Number(a.out || a.n === 0) - Number(b.out || b.n === 0));

  return (
    <ul className="grid max-h-[60dvh] grid-cols-3 gap-2 overflow-y-auto overscroll-contain
                   px-3 pb-4 sm:grid-cols-4">
      {rows.map(({ t, out, n }) => {
        const off = out || n === 0;
        return (
          <li key={t.id}>
            <button
              disabled={off}
              onClick={() => onPick(t.id)}
              className={[
                'tap relative flex h-full w-full flex-col items-center gap-1 overflow-hidden rounded-2xl bg-night px-1.5 pb-3 pt-2.5',
                'ring-1 ring-inset ring-gold/20 transition-transform duration-200 ease-brand',
                off ? 'cursor-not-allowed opacity-45 grayscale' : 'active:scale-[0.97] active:bg-night-3',
              ].join(' ')}
            >
              <TeamCrest teamId={t.id} short={t.short} size={38} />
              <span className="line-clamp-2 w-full text-balance text-center text-[12.5px] font-black leading-tight text-chalk"><bdi>{t.name}</bdi></span>
              <span className="mt-auto w-full truncate text-center text-[11.5px] font-bold leading-tight text-chalk-dim">
                {out
                  ? tt('lineup.picker.taken')
                  : opponentShortByTeam?.[t.id]
                    ? <bdi>{tt('lineup.picker.vs', { opp: opponentShortByTeam[t.id] })}</bdi>
                    : tt('lineup.picker.nPlayers', { n })}
              </span>
              <span aria-hidden="true" className="absolute inset-x-0 bottom-0 h-1" style={{ background: teamColor(t.id).primary }} />
            </button>
          </li>
        );
      })}
    </ul>
  );
}
