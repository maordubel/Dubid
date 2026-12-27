/**
 * Leaderboard.tsx — דירוג חכמים.
 *
 * מה השתנה מהגרסה הקודמת, ולמה:
 *
 *  1. **דירוג דטרמיניסטי.** קודם המיון היה לפי ניקוד בלבד, ושני
 *     משתמשים עם אותו ציון קיבלו סדר שתלוי בסדר ההגשה במערך.
 *     עכשיו רצה היררכיית שוברי השוויון המלאה (`rankEntries`), והמסך
 *     גם *אומר* מה שבר את השוויון. הברִיף אוסר הכרעה אקראית.
 *
 *  2. **בונוס דיפרנציאל.** מחושב כאן ולא במנוע, כי הוא תלוי בכל
 *     ההגשות יחד ולא בהרכב בודד.
 *
 *  3. **המשתמש תמיד רואה את עצמו.** גם במקום 127 מתוך 400. זו
 *     דרישה מפורשת בברִיף, והיא ההבדל בין "לוח תוצאות" לבין
 *     "התחרות שלי".
 *
 *  4. **טבלה במקום רשימה.** אותו קומפוננט נותן כרטיסים במובייל
 *     וטבלה בדסקטופ (`Table.tsx`).
 *
 *  5. ★ **אין תג "בוט".** היה כאן תג שסימן משתתפים שהמערכת
 *     הוסיפה. הוא הוסר, וגם השדה עצמו ירד מהמטען של
 *     `game.entries()` — הסתרה במסך אינה הסתרה ממי שפותח
 *     DevTools. המסד עדיין יודע מי בוט; המוצר לא מספר.
 *
 * שני מצבי המשחק חולקים תשתית אחת לגמרי — כל אחד רק עם ה-RuleSet
 * שלו, ולכן שני לוחות דירוג נפרדים. הברִיף אוסר למזג אותם.
 */
import { useMemo, useState, useEffect } from 'react';

import { buildLeaderboard, beatPercent, type LeaderboardRow } from '../lib/leaderboard.ts';
import type { TieBreakStage } from '../lib/scoring/ranking.ts';
import { TEAM_BY_ID, TEAMS, PLAYERS, shortName } from '../data/squads.ts';
import { GAMEWEEK } from '../data/fixtures.ts';
import { listEntries, getResults, subscribeToStore, scoringVisible, scoringIsLive, type LineupEntry } from '../lib/store.ts';
import type { LineupScore } from '../lib/scoring/types.ts';
import type { RuleSet } from '../lib/scoring/rules.ts';
import { Table, type Column } from './Table.tsx';
import { RivalLineup } from './RivalLineup.tsx';
import type { PoolPlayer, TeamMeta } from './SquadPicker.tsx';
import { modeTheme } from '../lib/modeTheme.ts';
import { NIGHT_PRESS as NP, MISREGISTER } from '../lib/pressPalette.ts';
import { useI18n } from '../lib/i18n/index.tsx';
import { displayName } from '../lib/i18n/names.ts';
import type { DictKey } from '../lib/i18n/dict.ts';

type TFn = (key: DictKey, vars?: Record<string, string | number>) => string;

const modeLabel = (t: TFn, m: 'full' | 'five'): string => t(m === 'full' ? 'mode.full.title' : 'mode.five.title');

/** מה שבר את השוויון — בשפה שמסבירה, לא בקוד. */
const TIEBREAK_KEY: Record<TieBreakStage, DictKey | null> = {
  total:        null,
  captain:      'board.lb.tb.captain',
  differential: 'board.lb.tb.differential',
  goals:        'board.lb.tb.goals',
  assists:      'board.lb.tb.assists',
  clean_sheets: 'board.lb.tb.cleanSheets',
  other:        'board.lb.tb.other',
  submitted_at: 'board.lb.tb.submittedAt',
};

type Row = LeaderboardRow<LineupEntry>;

export function Leaderboard({
  rulesByMode, userId,
}: {
  rulesByMode: Record<'full' | 'five', RuleSet>;
  /** מי אני — כדי להדגיש ולעגן את השורה שלי. */
  userId?: string;
}) {
  const { t, locale } = useI18n();
  const [, tick] = useState(0);
  useEffect(() => subscribeToStore(() => tick((n) => n + 1)), []);
  const [mode, setMode] = useState<'full' | 'five'>('five');

  const entries = listEntries(GAMEWEEK.id, mode);
  const results = getResults(GAMEWEEK.id);
  const rules = rulesByMode[mode];

  const rows = useMemo<Row[]>(
    () => (scoringVisible(results)
      ? buildLeaderboard({
          entries, performances: results.performances, outcomes: results.outcomes, rules, userId,
        })
      : []),
    [entries, results, rules, userId],
  );

  /*
   * ★ COMPARE — החוליה שהייתה חסרה
   *
   * הברִיף מגדיר PLAY → WATCH → RESULT → **COMPARE** → RETURN.
   * `RivalLineup` היה כתוב במלואו ולא היה מחובר לשום מקום, ולכן
   * COMPARE פשוט לא התקיים במוצר. לחיצה על שורה פותחת את ההרכב.
   *
   * אין כאן דלת חדשה: `game.entries` מחזירה `slots: []` לכל הגשה
   * שאינה שלי כל עוד `now() < lock_at`, והמסך הזה נפתח רק אחרי
   * פרסום. ההסתרה יושבת בשרת ולא כאן.
   */
  const [open, setOpen] = useState<Row | null>(null);

  const teams: TeamMeta[] = useMemo(
    () => TEAMS.map((tm) => ({ id: tm.id, short: tm.short, name: displayName({ he: tm.nameHe, en: tm.nameEn, el: tm.nameEl }, locale) })), [locale]);
  const pool: PoolPlayer[] = useMemo(
    () => PLAYERS.map((p) => ({
      id: p.id,
      teamId: p.teamId,
      position: p.position,
      name: displayName({ he: p.nameHe, en: p.nameEn, el: p.nameEl }, locale),
      nameShort: locale === 'he' ? shortName(p.nameHe) : displayName({ he: p.nameHe, en: p.nameEn, el: p.nameEl }, locale),
      shirt: p.shirt,
      price: p.price,
    })), [locale]);

  const me = rows.find((r) => r.isMe);
  /** מי שממש מעליי בנקודות (לא בשובר שוויון) — היעד הבא. */
  const above = me ? [...rows].reverse().find((r) => r.score.totalPoints > me.score.totalPoints) : undefined;
  // ★ אם אני מחוץ ל-20 הראשונים, אני עדיין רואה את עצמי — מעוגן בנפרד.
  const top = rows.slice(0, 20);
  const meOutsideTop = me && !top.some((r) => r.isMe) ? me : null;

  const columns: Column<Row>[] = [
    {
      key: 'rank',
      header: '#',
      width: '3.5rem',
      primary: true,
      render: (r) => <RankBadge rank={r.rank} tied={r.tied} />,
    },
    {
      key: 'name',
      header: t('board.lb.colPlayer'),
      primary: true,
      render: (r) => (
        <div className="min-w-0">
          {/* ★ שם הקבוצה בשורה הראשונה ושם המאמן מתחתיו.
              טבלה של שמות פרטיים היא רשימת אנשים; טבלה של שמות
              קבוצות היא ליגה. כשאין שם קבוצה, שם המאמן עולה
              לשורה הראשונה — שורה ריקה גרועה משתי שורות. */}
          <div className="font-press truncate text-[15px] font-black text-chalk">
            {r.entry.teamName || r.entry.displayName}
            {r.isMe && (
              <span className="ms-1.5 rounded bg-gold px-1.5 py-px text-[10px] font-black text-night">
                {t('board.lb.me')}
              </span>
            )}
          </div>
          <div className="truncate text-[12px] text-chalk-dim">
            {r.entry.teamName ? `${r.entry.displayName} · ` : ''}
            {captainLabel(t, r.score)}
            {r.tied && r.brokenBy && TIEBREAK_KEY[r.brokenBy]
              ? ` · ${t(TIEBREAK_KEY[r.brokenBy]!)}`
              : ''}
          </div>
          <InkBar value={r.score.totalPoints} max={rows[0]?.score.totalPoints ?? 0} />
        </div>
      ),
    },
    {
      key: 'captain',
      header: t('board.lb.colCaptain'),
      primary: false,
      numeric: true,
      width: '4.5rem',
      render: (r) => <span className="text-chalk-dim">{r.score.captainPoints}</span>,
    },
    {
      key: 'diff',
      header: t('board.lb.colRare'),
      primary: false,
      numeric: true,
      width: '4.5rem',
      render: (r) =>
        (r.score.differentialPoints ?? 0) > 0 ? (
          <span className="text-tekhelet">+{r.score.differentialPoints}</span>
        ) : (
          <span className="text-chalk-dim">—</span>
        ),
    },
    {
      key: 'total',
      header: t('board.lb.colPts'),
      primary: true,
      numeric: true,
      width: '4.5rem',
      render: (r) => (
        <span className="flex flex-col items-end leading-none">
          <span className="text-xl font-black text-gold">{r.score.totalPoints}</span>
          {/* ★ הפער מהמוביל — מה שבאמת שואלים כשמסתכלים על טבלה. */}
          {rows[0] && r.score.totalPoints < rows[0].score.totalPoints && (
            <span className="mt-1 text-[11px] text-chalk-dim" dir="ltr">−{rows[0].score.totalPoints - r.score.totalPoints}</span>
          )}
        </span>
      ),
    },
  ];

  return (
    <div className="mx-auto max-w-3xl px-4 py-5">
      {/* ★ כותרת מדור, כמו בעמוד פנימי של עיתון: קו כפול מעל,
          קו דק מתחת, ותת-כותרת בשורת פוליו. אותה שפה כמו הלובי
          ולא "כותרת של אפליקציה". */}
      <header className="mb-4">
        <div aria-hidden="true"
             style={{ borderTop: `3px solid ${NP.ruleStrong}`, borderBottom: `1px solid ${NP.rule}`, height: 4 }} />
        <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-1 py-2">
          <h2 className="font-press text-[26px] font-black leading-none"
              style={{ color: NP.ink, textShadow: MISREGISTER }}>
            {t('board.lb.title')}
          </h2>
          <span className="press-folio !whitespace-normal">
            {GAMEWEEK.label} · <span className="num">{entries.length}</span> {t('board.lb.lineups')}
            {scoringIsLive(results) && (
              <span className="ms-2 font-black" style={{ color: NP.ink }}>{t('board.lb.provisional')}</span>
            )}
          </span>
        </div>
        <div aria-hidden="true" style={{ borderTop: `1px solid ${NP.rule}` }} />
      </header>

      <div className="mb-4 flex gap-2">
        {(['five', 'full'] as const).map((m) => {
          const on = mode === m;
          const mt = modeTheme(m);
          return (
            <button
              key={m}
              onClick={() => setMode(m)}
              className="font-press tap flex-1 py-1.5 text-[14px] font-black transition-colors
                         duration-200 ease-brand"
              style={on
                ? { background: mt.accent, color: NP.paper }
                : { border: `1px solid ${NP.rule}`, color: NP.inkFaint }}
            >
              {modeLabel(t, m)}
            </button>
          );
        })}
      </div>

      {!scoringVisible(results) ? (
        /*
         * ★★ מה שהיה כאן, ולמה זה פגע ★★
         *
         * מסך אחד שאומר "הדירוג ייפתח כשהמחזור יסתיים". נכון,
         * ריק, וחסר תועלת: משתמש שהגיש ובא לבדוק מה קורה ראה
         * הודעה ולא ראה **אף אחד**. מחזור שנראה ריק אינו תחרות,
         * וזה בדיוק הרגע שבו הוא מפסיק לחכות לו.
         *
         * עכשיו הוא רואה את כל מי שכבר בפנים. ההרכבים עצמם
         * מוסתרים בשרת (`game.entries` מחזירה `hidden` ו-
         * `slots: []` לפני הנעילה), ולכן אי אפשר להעתיק בחירות
         * דקה לפני הסגירה — וזה בדיוק האיזון הנכון.
         */
        <ParticipantList entries={entries} userId={userId} mode={mode} />
      ) : (
        <>
          {/* ★ הכרטיס שלי — לפני הטבלה, תמיד נראה */}
          {me && (
            /* ★ תיבה ממוסגרת בקו כפול — הצורה של הודעה חשובה
               בעמוד מודפס. הכרטיס המעוגל הקודם היה שריד השפה
               הישנה, יושב בדיוק מתחת לכותרת עיתון. */
            <div className="mb-3 flex items-center gap-3 px-4 py-3"
                 style={{ border: `3px double ${NP.ruleStrong}`, background: 'rgba(216,178,92,.07)' }}>
              <RankBadge rank={me.rank} tied={me.tied} />
              <div className="min-w-0 flex-1">
                <div className="text-[11px] font-black uppercase tracking-wide text-gold">
                  {t('board.lb.yourResult')}
                </div>
                <div className="text-sm font-bold leading-snug text-chalk">
                  {t('board.lb.beat', { pct: beatPercent(me.rank, rows.length) })}
                </div>
                {above && (
                  <div className="text-[12.5px] leading-snug text-chalk-2">
                    {t('board.lb.toNext', { n: above.score.totalPoints - me.score.totalPoints, rank: above.rank })}
                  </div>
                )}
              </div>
              <div className="num text-2xl font-black text-gold" dir="ltr">
                {me.score.totalPoints}
              </div>
            </div>
          )}

          <Table
            columns={columns}
            rows={top}
            rowKey={(r) => r.entry.id}
            highlight={(r) => r.isMe}
            onRowClick={setOpen}
            caption={t('board.lb.caption', { mode: modeLabel(t, mode), n: rows.length })}
            empty={t('board.lb.empty', { mode: modeLabel(t, mode) })}
          />

          {/* ★ מתחת לטבלה ולא מעליה.
              מי שפתח דירוג בא לראות מספר אחד: שלו. שורת פרסום
              מעל הטבלה דוחפת אותו מטה בדיוק ברגע שהוא מחפש. */}
          {meOutsideTop && (
            <>
              <div className="py-2 text-center text-chalk-dim" aria-hidden="true">⋯</div>
              <Table
                columns={columns}
                rows={[meOutsideTop]}
                rowKey={(r) => r.entry.id}
                highlight={() => true}
                onRowClick={setOpen}
              />
            </>
          )}
        </>
      )}
      {open && (
        <RivalLineup
          entry={open.entry}
          score={open.score}
          rank={open.rank}
          mine={me && !open.isMe ? me.entry : undefined}
          mineScore={me && !open.isMe ? me.score : undefined}
          pool={pool}
          teams={teams}
          mode={mode}
          onClose={() => setOpen(null)}
        />
      )}

      {/* ★ הטבלה היא המסך שנקרא הכי לאט — המשתמש מחפש את עצמו
          ברשימה. רצועה מלאה כאן נקראת, ולכן היא כאן ולא שורה. */}
    </div>
  );
}

/**
 * רשימת המשתתפים — לפני שיש תוצאות.
 *
 * ★ למה זו לא טבלה
 *
 * טבלה בלי מספרים מזמינה את העין לחפש עמודה שאין. כאן אין מה
 * לדרג עדיין, ולכן זו **רשימה** לפי סדר ההגשה — וסדר ההגשה
 * הוא בדיוק מה שמעניין ברגע הזה: מי הספיק.
 */
export function ParticipantList({
  entries, userId, mode,
}: { entries: LineupEntry[]; userId?: string; mode: 'full' | 'five' }) {
  const { t } = useI18n();
  if (entries.length === 0) {
    /* ★ אותה שפה כמו שאר העמוד: תיבה מרובעת בקו העימוד, לא
       כרטיס אפליקציה מעוגל מתחת לכותרת עיתון. */
    return (
      <div className="px-4 py-8 text-center"
           style={{ border: `1px solid ${NP.rule}`, background: NP.card }}>
        <div className="mx-auto mb-3 h-1 w-12" style={{ background: NP.gold }} />
        <p className="font-press font-black text-chalk">{t('board.lb.noneYet')}</p>
        <p className="mt-1 text-sm text-chalk-dim">
          {t('board.lb.beFirst', { mode: modeLabel(t, mode) })}
        </p>
      </div>
    );
  }

  return (
    <div className="overflow-hidden" style={{ border: `1px solid ${NP.rule}`, background: NP.card }}>
      <div className="flex items-baseline justify-between px-4 py-2.5"
           style={{ borderBottom: `1px solid ${NP.rule}` }}>
        <span className="text-[11px] font-black tracking-[2px]" style={{ color: NP.gold }}>
          {t('board.lb.alreadyIn')}
        </span>
        <span className="text-[11px] text-chalk-dim">
          {t('board.lb.opensWithResults')}
        </span>
      </div>
      <ul>
        {entries.map((e, i) => {
          const isMe = !!userId && e.userId === userId;
          return (
            <li
              key={e.id}
              className={`flex items-center gap-3 border-b border-gold/10 px-4 py-2.5 last:border-0
                          ${isMe ? 'bg-gold/10' : ''}`}
            >
              <span className="num w-6 shrink-0 text-[12px] text-chalk-dim">{i + 1}</span>
              <span className="min-w-0 flex-1">
                <span className="font-press block truncate text-[15px] font-black text-chalk">
                  {e.teamName || e.displayName}
                  {isMe && (
                    <span className="ms-1.5 rounded bg-gold px-1.5 py-px text-[10px]
                                     font-black text-night">{t('board.lb.me')}</span>
                  )}
                </span>
                {e.teamName && (
                  <span className="block truncate text-[11px] text-chalk-dim">
                    {e.displayName}
                  </span>
                )}
              </span>
              {/* ★ "מוכן" ולא ניקוד. אין עדיין ניקוד, ומספר מומצא
                  ברגע הזה היה הופך רשימה כנה לטבלה משקרת. */}
              <span className="shrink-0 text-[11px] font-bold text-chalk-dim">
                {e.hidden ? t('board.lb.lineupHidden') : t('board.lb.lineupYours')}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

/**
 * המקום בטבלה, כמו מספר עמוד שהוטבע בדפוס: לוח קטום פינות.
 * זהב מלא, כסף מלא, ארד מלא, ומהרביעי והלאה מסגרת בלבד — כך שלושת
 * הראשונים נבדלים גם בצורה ולא רק בגוון.
 */
const PLATE = 'polygon(7px 0,100% 0,100% calc(100% - 7px),calc(100% - 7px) 100%,0 100%,0 7px)';
function RankBadge({ rank, tied }: { rank: number; tied: boolean }) {
  const { t } = useI18n();
  const fill = rank === 1 ? NP.gold : rank === 2 ? '#C9CDD2' : rank === 3 ? '#C98A54' : null;
  return (
    <div
      title={tied ? t('board.lb.tie') : undefined}
      className="grid h-9 w-9 shrink-0 place-items-center"
      style={{ clipPath: PLATE, background: fill ?? NP.rule }}
    >
      <span className="num grid place-items-center text-[17px] leading-none"
            style={fill
              ? { width: 31, height: 31, clipPath: PLATE, border: `1px solid ${NP.paper}`, color: NP.paper }
              : { width: 34, height: 34, clipPath: PLATE, background: '#17130e', color: NP.inkDim }}>
        <span dir="ltr">{rank}{tied && <span className="text-[10px]">=</span>}</span>
      </span>
    </div>
  );
}

/** קו דיו באורך היחס למוביל: את הפער רואים לפני שקוראים מספר. */
function InkBar({ value, max }: { value: number; max: number }) {
  if (!(max > 0) || value <= 0) return null;
  return (
    <span aria-hidden="true" className="mt-1.5 block h-[3px]" style={{ background: 'rgba(216,178,92,.14)' }}>
      <span className="block h-full" style={{ width: `${Math.min(100, (value / max) * 100)}%`, background: NP.gold }} />
    </span>
  );
}

function captainLabel(t: TFn, score: LineupScore): string {
  const c = score.players.find((p) => p.isCaptain);
  return c ? `${t('board.lb.captainLabel')}: ${TEAM_BY_ID.get(c.teamId)?.short ?? ''} · ${c.subtotal}` : '';
}
