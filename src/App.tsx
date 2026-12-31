/**
 * App.tsx — חיווט הפלטפורמה המאוחדת.
 *
 * דוביד שוויצר = מנוע הניקוד + PWA + מיתוג של dubid-web, מחובר לסגל
 * המלא (14 קבוצות · 350 שחקנים) שהיה בפרויקט ה-5x5, פלוס לוח משחקים
 * אמיתי למחזור הנוכחי ולוח ניהול אחורי (`/#admin`) שמזין תוצאות עד
 * שיתחבר API כדורגל. שני החלקים חיים עכשיו באותו קוד, אותו מנוע ניקוד,
 * אותה שפת עיצוב — לא שתי אפליקציות מודבקות זו לזו.
 */
import { lazy, Suspense, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useI18n } from './lib/i18n/index.tsx';
import { tr, activeLocale } from './lib/i18n/dict.ts';
import { INTL_TAG, splitAt } from './lib/i18n/lazy.ts';
import { displayName as pickDisplayName } from './lib/i18n/names.ts';
import { selectedLeague, primeLeagueTimezone, waitForIncoming, incomingState, subscribeIncoming, incomingLanding, clearIncomingLanding, knownLeagues, fetchLeaguesResult, planLanding, type IncomingState, type LandingNote } from './lib/league.ts';
import { reportDubidOutcome } from './lib/ecosystem.ts';
import { track } from './lib/analytics.ts';
import { LeagueLoadError } from './components/LeagueLoadError.tsx';
import { InviteSheet } from './components/InviteSheet.tsx';
import type { DictKey } from './lib/i18n/dict.ts';
import { ensureIdentity, storedDisplayName, setDisplayName, subscribeToIdentity, watchAuth,
  finishPendingMerge,
  type Identity } from './lib/identity.ts';

import { AppShell, AppHeader } from './components/AppShell.tsx';
import type { NavItem } from './components/BottomNav.tsx';
import { Lobby, type LobbyMode, type LobbyFixture } from './components/Lobby.tsx';
import { Arena } from './components/Arena.tsx';
import { DubelCredit } from './components/DubelCredit.tsx';
import { ShadesDivider } from './components/Shades.tsx';
import { DUBID_URL } from './lib/growth.ts';
import { GameweekStatus, isSubmissionOpen, type Gameweek } from './lib/gameweek.ts';
import { serverNow } from './lib/serverTime.ts';
import { SquadPicker, type PoolPlayer, type TeamMeta } from './components/SquadPicker.tsx';
import { ShareCard } from './components/ShareCard.tsx';
import { NextRoundCard } from './components/NextRoundCard.tsx';
import { PublicBoard } from './components/PublicBoard.tsx';
import { AccountSheet } from './components/AccountSheet.tsx';
import { RegisterNudge, readDismissed } from './components/RegisterNudge.tsx';
import { shouldNudge, shouldOfferPass, PASS_OFFERED_KEY } from './lib/nudge.ts';
import { PassSheet } from './components/PassSheet.tsx';
import {
  issueGuestPass, passState, passLink, passFromUrl, redeemAccessCode,
  oauthErrorFromUrl,
} from './lib/identity.ts';
import { type PassCardData } from './lib/passCard.ts';

/** האם כבר הצענו את הכרטיס במכשיר הזה. */
function passOfferedBefore(): boolean {
  try { return localStorage.getItem(PASS_OFFERED_KEY) === '1'; } catch { return false; }
}
import { LockedLineup } from './components/LockedLineup.tsx';
import { Splash } from './components/Splash.tsx';
import { LeagueGateHost } from './components/LeagueGate.tsx';
import { RevealShare } from './components/RevealShare.tsx';
import type { RevealCardData } from './lib/revealCard.ts';
import { LockMoment } from './components/LockMoment.tsx';
import { modeTheme } from './lib/modeTheme.ts';
import { text as contentText, subscribeToContent } from './lib/content.ts';
import { GameStatusBadge } from './components/GameStatusBadge.tsx';
import { IconHome, IconLineup, IconArena, IconRanking, IconRules } from './components/NavIcons.tsx';

import { LEAGUE, TEAMS, PLAYERS, shortName, TEAM_BY_ID } from './data/squads.ts';
import {
  GAMEWEEK, GAMEWEEK_DEADLINE, FIRST_KICKOFF, OPPONENT_BY_TEAM,
  FIXTURES, kickoffTimeLabel, localizedRoundLabel,
  fixtureScore,
} from './data/fixtures.ts';
import { resolveRules, IL_PREMIER, DUBID_5X5, DUBID_5X5_BUDGET } from './lib/scoring/rules.ts';
import { scoreLineup } from './lib/scoring/engine.ts';
import { buildLeaderboard } from './lib/leaderboard.ts';
import { describeRound } from './lib/roundPhase.ts';
import { RoundBar, FixturesBoard, FixturesSheet, type RoundUse, type PicksByTeam } from './components/RoundBar.tsx';
import { timeOnly } from './lib/roundContext.ts';
import { leagueTimezone } from './lib/leagueTz.ts';
import { pulseCounts, usePulse } from './lib/pulse.ts';
import { distinctShortNames } from './lib/playerNames.ts';
import { pickName, cleanTeamName, TEAM_NAME_MAX } from './lib/teamNames.ts';
import { NIGHT_PRESS as NP, MISREGISTER } from './lib/pressPalette.ts';
import { lineText } from './lib/scoring/labels.ts';
import {
  ruleBlocks, exampleScore, tiebreakSteps,
} from './lib/rulesExplain.ts';
import { checkLeagueCapacity, formatIssue } from './lib/scoring/validate.ts';
import { useLineup } from './state/useLineup.ts';
import { myLeagues } from './lib/leagueStore.ts';
import { myProfile } from './lib/identity.ts';
import {
  getResults, saveEntry, listEntries, findMyEntry, deleteEntry, subscribeToStore,
  hydrate, startRealtime, storeStatus, errorMessageHe, getGameweekState,
  type LineupEntry,
  scoringVisible, scoringIsLive,
} from './lib/store.ts';
import {
  hydrateLiveData, startLiveDataRealtime, subscribeToLiveData, liveDataVersion, liveDataStatus,
  currentGameweekCode, ruleOverrides, playerStatus,
  clubCap,
} from './lib/liveData.ts';
import { applyOverrides } from './lib/ruleOverrides.ts';
import { computeGameStatus, type GameStatus } from './lib/gameStatus.ts';
import type { PlayerPerformance, TeamOutcome } from './lib/scoring/types.ts';
import type { RuleSet } from './lib/scoring/rules.ts';
import type { ShareCardData } from './lib/shareCard.ts';

/* ★ לוח הניהול נטען רק ב-/admin — שחקן לא מוריד קוד שהוא לא יראה. */
const AdminPanel = lazy(() => import('./components/AdminPanel.tsx').then((m) => ({ default: m.AdminPanel })));

type Mode = 'full' | 'five';

const SITE_URL = DUBID_URL;

/**
 * ★ חמישה פריטים, לא שישה.
 *
 * "הכרטיס" ירד מהניווט התחתון והפך ליעד: מגיעים אליו מהלובי
 * ומכפתור בהרכב הנעול, כלומר בדיוק ברגע שיש מה לראות בו. פריט
 * ניווט קבוע למסך שרוב הזמן ריק הוא בזבוז של אחת מחמש משבצות.
 *
 * במקומו נכנסה "הזירה" — פיצ׳ר שלם שהיה כתוב, בדוק, ובלי דרך
 * להגיע אליו.
 */
/** שם המסך בכותרת. מקור אחד, ולא מחרוזת מודבקת בכל ענף. */
const SCREEN_TITLE: Record<string, DictKey> = {
  lineup: 'nav.lineup',
  arena: 'nav.arena',
  leaderboard: 'lobby.ranking',
  card: 'shell.screen.card',
  rules: 'shell.screen.rules',
};

/**
 * ★ הסדר כאן הוא הסדר על המסך, וההרכב יושב באמצע בכוונה.
 *
 * `primary` מרים אותו לעיגול זהב שחורג מעל הפס. הפעולה שכל
 * המוצר משרת לא צריכה להיראות כמו אחת מחמש אפשרויות שוות.
 * ב-RTL הפריט הראשון במערך מופיע מימין; האמצעי נשאר באמצע
 * בשני הכיוונים, ולכן אין כאן תלות בשפה.
 */
/**
 * ★ «טבלה» נכנסה שנייה, מיד אחרי הבית.
 *
 * זה המסך היחיד שעובד גם בלי להגיש: מה קורה בליגה עכשיו, מה
 * התוצאות, ומי מוביל. מי שלא הספיק להגיש הגיע עד היום למסך
 * שאומר לו בעקיפין שאין לו מה לעשות כאן — וזה בדיוק האדם שהכי
 * כדאי להחזיר בשבוע הבא.
 *
 * ★ שישה פריטים ולא חמישה, ובכוונה: «חוקים» נשאר.
 *
 * הפיתוי היה להוריד אותו כדי לשמור על חמישה. אבל מסך שאי אפשר
 * להגיע אליו הוא מסך שלא קיים, והחוקים הם מה שמסביר למה הניקוד
 * יצא כמו שיצא — בדיוק השאלה שנשאלת אחרי מחזור גרוע. ב-390px
 * שישה פריטים הם ~65px כל אחד, עדיין מעל יעד המגע.
 */
const NAV: NavItem[] = [
  { id: 'home',        label: 'nav.home',    icon: <IconHome /> },
  { id: 'lineup',      label: 'nav.lineup',  icon: <IconLineup />, primary: true },
  { id: 'leaderboard', label: 'nav.ranking',  icon: <IconRanking /> },
  { id: 'arena',       label: 'nav.arena',  icon: <IconArena /> },
  { id: 'rules',       label: 'nav.rules',  icon: <IconRules /> },
];

/**
 * ★ הניתוב לניהול — שתי כתובות, ובכוונה.
 *
 *     dubid.dubelteam.com/admin      ← זו שכותבים
 *     dubid.dubelteam.com/#admin     ← זו שהייתה, וממשיכה לעבוד
 *
 * הראשונה קלה לזכור ולהקליד בטלפון. השנייה נשארת כי היא כבר
 * שמורה במקומות, ושבירת כתובת קיימת היא עבודה מיותרת.
 *
 * `vercel.json` כבר מפנה כל נתיב ל-`index.html`, ולכן `/admin`
 * מגיע לאפליקציה ולא ל-404. **בלי rewrite כזה, הנתיב ישבר
 * בייצור אבל יעבוד בפיתוח** — הסוג הגרוע ביותר של תקלה.
 */
function useAdminRoute(): boolean {
  const [isAdmin, setIsAdmin] = useState(() => matchAdmin());
  useEffect(() => {
    const onChange = () => setIsAdmin(matchAdmin());
    window.addEventListener('hashchange', onChange);
    window.addEventListener('popstate', onChange);
    return () => {
      window.removeEventListener('hashchange', onChange);
      window.removeEventListener('popstate', onChange);
    };
  }, []);
  return isAdmin;
}

function matchAdmin(): boolean {
  try {
    const path = window.location.pathname.replace(/\/+$/, '').toLowerCase();
    return window.location.hash === '#admin' || path === '/admin';
  } catch {
    return false;
  }
}

export function App() {
  const admin = useAdminRoute();
  if (admin) {
    return (
      <Suspense fallback={null}>
      <AdminPanel
        onExit={() => {
          // יוצאים משתי הכתובות גם יחד, אחרת חזרה לאפליקציה
          // מהנתיב `/admin` הייתה משאירה את המסך פתוח.
          window.location.hash = '';
          if (window.location.pathname.toLowerCase().startsWith('/admin')) {
            window.history.replaceState(null, '', '/');
          }
          window.dispatchEvent(new Event('popstate'));
        }}
      />
      </Suspense>
    );
  }
  return <MainApp />;
}

/**
 * המחזור שהמסך עובד עליו.
 *
 * ★ השרת קודם, הזרע אחריו. `GAMEWEEK.id` הוא ערך ההתחלה שנטען
 *   עם ה-JavaScript; ברגע ש-`hydrateLiveData` ענתה, הוא כבר
 *   מעודכן ממילא. הפונקציה הזו קיימת כדי שאף מסך לא יקרא
 *   קבוע ישירות — וכך אין מקום שנשאר מאחור.
 */
/** CF-04: one short line per landing note, in the visitor's language. */
function landingNoteText(n: LandingNote): string {
  switch (n.key) {
    case 'landing.formatSwitched': return tr(n.key, { wanted: tr(`mode.${n.wanted}.title`), open: tr(`mode.${n.open}.title`) });
    case 'landing.roundOpen':
    case 'landing.roundLocked': return tr(n.key, { n: n.round });
    default: return tr(n.key);
  }
}

function gwCode(): string {
  return currentGameweekCode() || GAMEWEEK.id;
}

function MainApp() {
  const { t, locale } = useI18n();
  const leagueName = pickDisplayName({ he: LEAGUE.nameHe, en: LEAGUE.nameEn }, locale);
  const navItems = useMemo(
    () => NAV.map((i) => ({ ...i, label: t(i.label as DictKey) })),
    [t],
  );
  const [tab, setTab] = useState('home');
  const [mode, setMode] = useState<Mode>('full');
  const [, tick] = useState(0);
  useEffect(() => subscribeToStore(() => tick((n) => n + 1)), []);

  /**
   * ★ העלייה: זהות → נתונים → זמן אמת. בסדר הזה.
   *
   * הזהות ראשונה כי `entries` מחזירה לפני הנעילה רק את ההגשה של
   * הקורא — בלי סשן, המשתמש לא רואה את ההרכב של עצמו.
   * `startRealtime` אחרון כי אין טעם להאזין לשינויים לפני שיש
   * תמונה להשוות אליה.
   */
  /**
   * ★ מסך הפתיחה יורד כשהנתונים מוכנים — לא לפי טיימר.
   *
   * `booted` נדלק אחרי שהזהות והליגה הגיעו. `Splash` מחזיק את
   * עצמו עד שגם הציור נגמר, ויש לו תקרה קשיחה משלו. כאן אנחנו
   * רק אומרים לו "אפשר".
   */
  const [booted, setBooted] = useState(false);
  const [splashGone, setSplashGone] = useState(false);

  /**
   * ★ העלייה: זהות → דאטת כדורגל. **בלי** ההגשות.
   *
   * ההגשות והערוץ שלהן שייכים למחזור מסוים, ולכן הם חיים בבלוק
   * שלמטה שמפתחו הוא המחזור עצמו. פיצול כזה נראה מיותר עד הפעם
   * הראשונה שהאדמין מחליף מחזור — ואז הוא מה שמונע שני ערוצים
   * חיים במקביל.
   */
  const [loadFailed, setLoadFailed] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const bootOnce = async (force: boolean) => {
    /* ★ D07: עלייה שנכשלה (זהות/רשת) לא משאירה את המסך תקוע לנצח — מסך כשל
       עם «נסה שוב». תקרה של 15 שניות: רשת תלויה אינה "עדיין טוען". */
    /* ★ CF-07: a FAN LIFE link that names a league is decided BEFORE another league's data is hydrated —
       with a short ceiling, so a hung read never holds the app (the retry stays on screen). */
    let switching = false;
    try {
      await Promise.race([
        (async () => {
          const incoming = waitForIncoming(2500);
          await ensureIdentity();
          if ((await incoming).kind === 'switching') { switching = true; return; }
          await hydrateLiveData(force);
          await primeLeagueTimezone();
        })(),
        new Promise((_, reject) => setTimeout(() => reject(new Error('BOOT_TIMEOUT')), 15_000)),
      ]);
    } catch {
      setLoadFailed(true);
      return;
    }
    if (switching) return;   // the page reloads into the league the link named
    /* ★ ליגה לא-ראשית שלא נטענה מהשרת: לא מציגים לה את הזרע הישראלי, וגם
       **לא מחליפים אותה בשקט** לראשית. מסך כשל עם «נסה שוב» / «בחר ליגה אחרת». */
    if (selectedLeague() && !liveDataStatus().fromServer) { setLoadFailed(true); return; }
    setLoadFailed(false);
    setBooted(true);
  };
  useEffect(() => { void bootOnce(false); }, []);

  /* דאטת הכדורגל השתנתה (האדמין ערך משהו) → רינדור מחדש. */
  const [liveVersion, setLiveVersion] = useState(0);
  useEffect(() => subscribeToLiveData(() => setLiveVersion(liveDataVersion())), []);
  /* טקסט שיווקי שהאדמין ערך — רינדור מחדש, בלי רענון. */
  useEffect(() => subscribeToContent(() => setLiveVersion((n) => n + 1)), []);

  /**
   * ★ ערוץ הדאטה — עצמאי מהמחזור, ולכן נרשם פעם אחת.
   *   הוא זה שמגלה **שהמחזור התחלף**, ולכן הוא לא יכול להיות
   *   מפתוח לפי המחזור הנוכחי.
   */
  useEffect(() => startLiveDataRealtime(), []);

  /**
   * ★★ המחזור הפעיל — טעינה **וערוץ**, במקום אחד ★★
   *
   * זה היה באג חמור: העלייה פתחה `startRealtime('gw-2')` ושמרה
   * את הסגירה שלו במערך שנוקה רק בפירוק הקומפוננטה. כשהאדמין
   * החליף למחזור 3, בלוק שני פתח ערוץ **נוסף** — והישן נשאר חי.
   * מאותו רגע, כל הגשה של משתמש אחר הפעילה את שני המאזינים:
   * `hydrate('gw-2')` ו-`hydrate('gw-3')`. מי שסיים אחרון קבע
   * את התמונה, והמסך היה קופץ בין שני מחזורים באקראי.
   *
   * עכשיו: **מפתח אחד** (`activeCode`), ולכן React מפרק את הערוץ
   * הישן לפני שהוא בונה את החדש. אי אפשר לקבל שניים.
   *
   * ★ `cancelled` נבדק **לפני** ההרשמה ולא רק בניקוי: אם המחזור
   *   התחלף שוב בזמן שהטעינה באוויר, `stop` היה נכתב אחרי
   *   שהניקוי כבר רץ — ואז הערוץ הזה לא היה נסגר לעולם.
   */
  const activeCode = currentGameweekCode() || GAMEWEEK.id;
  useEffect(() => {
    if (!booted || !activeCode) return;
    let cancelled = false;
    let stop: (() => void) | undefined;

    void hydrate(activeCode, true).then(() => {
      if (cancelled) return;
      stop = startRealtime(activeCode);
    });

    return () => { cancelled = true; stop?.(); };
  }, [booted, activeCode]);

  /**
   * ★ השעון — נקודה אחת, פעימה אחת בשנייה.
   *
   * קודם `serverNow()` נקרא ישירות ב-JSX, כלומר **בכל רינדור**.
   * הלובי הוסיף לזה מונה פנימי משלו שגם הוא התקדם — ולכן אחרי
   * רינדור מחדש (למשל כשמישהו אחר הגיש והגיע אירוע זמן אמת)
   * הזמן נספר פעמיים: השעון קפץ קדימה, הגיע ל-00:00, והמסך
   * הכריז "נעול" בזמן שהשרת עדיין קיבל הגשות.
   *
   * עכשיו הערך משתנה פעם בשנייה בדיוק, והוא מוזרק פנימה כמות
   * שהוא. אין מונה שני שאפשר לו להתקדם בנפרד.
   */
  const [clockTick, setClockTick] = useState(0);
  useEffect(() => {
    const t = setInterval(() => setClockTick((n) => n + 1), 1000);
    return () => clearInterval(t);
  }, []);
  const nowMs = useMemo(() => serverNow(), [clockTick]);

  /* ★ `liveVersion` בכל תלות שנגזרת מהסגל או מהלוח.
     בלעדיו: האדמין מוסיף שחקן, המערך מתעדכן, ו-`useMemo` עם
     `[]` ממשיך להחזיר את הרשימה מהרינדור הראשון — כלומר בדיוק
     הבאג שתוקן, רק שכבה אחת מעל. */
  const cap = clubCap();
  const resolved = useMemo(
    () => resolveRules(TEAMS.length, { ...IL_PREMIER, constraints: { ...IL_PREMIER.constraints, maxPlayersPerTeam: cap } }),
    [liveVersion, cap]);

  /**
   * ★★ האיזון מגיע מהשרת ★★
   *
   * `applyOverrides` מחיל את מה שהאדמין שינה (`game.scoring_rules()`)
   * על ברירות המחדל שבקוד. מפה ריקה = בדיוק המשחק של אתמול.
   *
   * ★ למה זה נכון לחשב את זה בדפדפן
   *
   * הדירוג מחושב היום בדפדפן, מנתוני השרת (`buildLeaderboard` →
   * `scoreLineup`). כל המכשירים מקבלים את **אותם** override-ים
   * מאותו מקור, ולכן כולם מגיעים לאותו מספר. אילו האיזון היה
   * מוחל רק אצל חלק, היינו מקבלים שני דירוגים — וזה בדיוק מה
   * שהמעבר לשרת בא לסיים.
   */
  const overrides = ruleOverrides();
  const withCap = (r: RuleSet): RuleSet =>
    r.constraints.maxPlayersPerTeam === cap ? r
      : { ...r, constraints: { ...r.constraints, maxPlayersPerTeam: cap } };
  const fullRules = useMemo(
    () => withCap(applyOverrides(resolved.rules, overrides)), [resolved.rules, overrides, liveVersion, cap]);
  const fiveRules = useMemo(
    () => withCap(applyOverrides(DUBID_5X5, overrides)), [overrides, liveVersion, cap]);
  const rulesByMode: Record<Mode, RuleSet> = { full: fullRules, five: fiveRules };
  const capacityIssue = useMemo(
    () => checkLeagueCapacity(TEAMS.length, { ...fullRules, constraints: { ...fullRules.constraints, lineupSize: 11 } }),
    [fullRules],
  );

  const teams: TeamMeta[] = useMemo(
    () => TEAMS.map((t) => ({ id: t.id, short: t.short, name: t.nameHe })),
    [liveVersion],
  );
  const pool: PoolPlayer[] = useMemo(() => {
    /* ★ H02: שני "Cohen" במאגר → "N. Cohen" / "O. Cohen", לא שני כרטיסים זהים. */
    const shorts = distinctShortNames(PLAYERS.map((p) => ({ id: p.id, name: p.nameHe })));
    return PLAYERS.map((p) => ({
      id: p.id,
      teamId: p.teamId,
      position: p.position,
      name: p.nameHe,
      nameShort: shorts.get(p.id) ?? shortName(p.nameHe),
      /* ★ מספר החולצה נדרש לדמות המצוירת על המגרש. הוא כבר
         היה ב-`PLAYERS` ופשוט לא הועבר הלאה. */
      shirt: p.shirt,
      price: p.price,
      /* ★ D09: זמינות — פצוע/מורחק נשאר בחיר (כלל המוצר), אבל מסומן. */
      status: ((st) => (st === 'injured' || st === 'suspended' ? st : undefined))(playerStatus(p.id)),
    }));
  }, [liveVersion]);
  const priceById = useMemo(
    () => new Map(PLAYERS.map((p) => [p.id, p.price])), [liveVersion]);

  /** "נגד מי משחקים" — לתצוגה בגיליון בחירת השחקן, לפי מחזור נוכחי. */
  const opponentShortByTeam: Record<string, string> = useMemo(() => {
    const map: Record<string, string> = {};
    for (const t of TEAMS) {
      const opp = OPPONENT_BY_TEAM[t.id];
      /* ★ D09: בית/חוץ ליד היריבה — "נגד מכבי (ב)" אומר יותר מ"נגד מכבי". */
      if (opp) {
        const short = TEAM_BY_ID.get(opp.opponentId)?.short ?? '';
        map[t.id] = short ? `${short} (${tr(opp.isHome ? 'lineup.picker.home' : 'lineup.picker.away')})` : '';
      }
    }
    return map;
  }, [liveVersion, locale]);

  /** ★ U02/M04: בגיליון הבחירה — שם מלא של היריבה, בית/חוץ ושעת הפתיחה. */
  const opponentLongByTeam: Record<string, string> = useMemo(() => {
    const map: Record<string, string> = {};
    for (const tm of TEAMS) {
      const opp = OPPONENT_BY_TEAM[tm.id];
      if (!opp) continue;
      const o = TEAM_BY_ID.get(opp.opponentId);
      const day = new Date(opp.fixture.kickoff).toLocaleDateString(
        locale === 'he' ? 'he-IL' : locale === 'el' ? 'el-GR' : 'en-GB',
        { weekday: 'short', timeZone: leagueTimezone() });
      map[tm.id] = `${o?.nameHe ?? o?.short ?? ''} (${tr(opp.isHome ? 'lineup.picker.home' : 'lineup.picker.away')}) · ${day} ${timeOnly(opp.fixture.kickoff)}`;
    }
    return map;
  }, [liveVersion, locale]);

  /**
   * ★ מי אני.
   *
   * קודם זה היה מזהה אקראי ב-`localStorage` — כלומר זהות של
   * דפדפן, לא של אדם. אותו משתמש בטלפון ובמחשב היה שני מתחרים,
   * וניקוי דפדפן היה מוחק אדם.
   *
   * עכשיו זה מזהה ה-auth של Supabase (אנונימי, בלי הרשמה),
   * ואין ברירת מחדל מקומית: עד שהוא מגיע המחרוזת ריקה, וכל מה
   * שנגזר ממנה (`isMe` בדירוג, ההגשה שלי) פשוט עוד לא ידוע.
   *
   * ★ מזהה מומצא היה גרוע יותר מאשר כלום: הוא היה גורם למסך
   *   לומר "זו ההגשה שלך" על שורה של מישהו אחר.
   */
  const [userId, setUserId] = useState('');
  useEffect(() => { void ensureIdentity().then((id) => setUserId(id.id)); }, []);

  /** הזהות המלאה — לצורך ההצעה להירשם. `null` עד שהיא נטענת. */
  const [identity, setIdentity] = useState<Identity | null>(null);
  useEffect(() => subscribeToIdentity(setIdentity), []);

  /* ★★ בלי זה, חזרה מגוגל נראית כמו "כלום לא קרה".
     הסשן נקלט אסינכרונית אחרי שהאפליקציה כבר עלתה, ואף מסך
     לא מסתכל שוב. ראו את ההסבר המלא ב-`watchAuth`. */
  useEffect(() => watchAuth(), []);

  /* ★ מיזוג ממתין גם בעלייה רגילה, לא רק באירוע התחברות.
     משתמש שחזר מגוגל והלשונית נטענה מחדש לפני שהאירוע נורה
     היה נשאר עם אסימון תקוע — כלומר עם ההרכבים על החשבון
     האנונימי הישן, בלי שידע. */
  useEffect(() => { void finishPendingMerge(); }, []);

  // שני הרכבים חיים תמיד, במקביל — לא נוצרים/נהרסים עם מעבר טאב,
  // כדי שהעבודה על אחד לא תימחק כשעוברים לשני ואז חוזרים.
  const luFull = useLineup(fullRules.constraints.formationAllowed[0], fullRules, {
    lineupId: 'draft-full', userId, gameweekId: gwCode(), mode: 'full',
  });
  const luFive = useLineup(fiveRules.constraints.formationAllowed[0], fiveRules, {
    lineupId: 'draft-5x5', userId, gameweekId: gwCode(), mode: 'five',
  });
  const luByMode = { full: luFull, five: luFive };
  const lu = luByMode[mode];
  const rules = rulesByMode[mode];

  const fiveCost = useMemo(
    () => (mode === 'five'
      ? lu.lineup.slots.reduce((sum, s) => sum + (s.playerId ? priceById.get(s.playerId) ?? 0 : 0), 0)
      : 0),
    [mode, lu.lineup, priceById],
  );
  const overBudget = mode === 'five' && fiveCost > DUBID_5X5_BUDGET;

  /* ---------------- קלטי הלובי ---------------- */

  const displayName = storedDisplayName() || undefined;

  const results = getResults(gwCode());

  /**
   * ★ הדדליין מגיע מהשרת, לא מהמכשיר.
   *
   * `getGameweekState()` היא `game.gameweek_state('gw-2')` —
   * אותה שורה שאוכפת את הנעילה ב-`submit_entry`. כל עוד הלובי
   * חישב דדליין בעצמו, היה אפשר שהמסך יראה "פתוח" בזמן שהשרת
   * כבר דוחה — והמשתמש לוחץ "הגש" ומקבל שגיאה בלי להבין למה.
   *
   * `GAMEWEEK_DEADLINE` נשאר כגיבוי לפריים הראשון, ומאז המעבר
   * הוא גם עצמו מתעדכן מ-`game.fixtures()`.
   *
   * ★ הסטטוס נלקח מהשרת כשהוא נחרץ (`locked`/`live`/`settled`),
   *   כי אדמין יכול לנעול מוקדם — ושעון שאומר "עוד 3 שעות" מול
   *   מחזור נעול הוא בדיוק המסך שגורם לאנשים לחשוב שהמוצר שבור.
   */
  const gwState = getGameweekState();

  const lobbyGameweek: Gameweek = useMemo(() => {
    const deadlineAt = gwState?.lockAt ?? GAMEWEEK_DEADLINE;
    /* ★ הרשימה נגזרת מ"מה עוד פתוח", ולא מונה מצבים נעולים.
     *
     *   קודם היא הייתה `['locked','live','settled']`. שתי תקלות
     *   בתוכה:
     *
     *    · `'settled'` הוא ערך מת. `db/05_gameweek_lock.sql`
     *      החליף אותו ב-`'published'` ואף שורה במסד לא נושאת
     *      אותו יותר — כלומר תנאי שלא מתקיים לעולם.
     *    · `'scoring'` ו-`'archived'` **חסרו**. מחזור באחד מהם
     *      הוצג בלובי כפתוח, עם שעון שרץ — והשרת דחה כל הגשה
     *      (`submit_entry` מקבל רק `open`/`draft`). זה בדיוק
     *      המסך שגורם למשתמש לחשוב שהמוצר שבור.
     *
     *   רשימת הפתוחים קצרה, סופית, ונשברת רק אם באמת נוסף מצב
     *   חדש — ואז ברירת המחדל הבטוחה היא "נעול". */
    const OPEN_STATUSES = ['draft', 'open'];
    const serverLocked = gwState ? !OPEN_STATUSES.includes(gwState.status) : false;
    return {
      id: gwCode(),
      number: gwState?.number ?? GAMEWEEK.number ?? 1,
      label: GAMEWEEK.label,
      status: results.published
        ? GameweekStatus.Published
        /* ★ `nowMs` ולא `serverNow()`.
           קודם הזמן נקרא בתוך `useMemo` שלא היה תלוי בו — ולכן
           ברגע שהסטטוס חושב פעם אחת כ"פתוח", הוא נשאר פתוח
           לנצח: המשתמש היה יושב מעבר לדדליין ורואה מחזור שמקבל
           הגשות. עכשיו הפעימה השנייתית היא תלות אמיתית. */
        : !serverLocked && Date.parse(deadlineAt) > nowMs
          ? GameweekStatus.Open
          : GameweekStatus.Locked,
      deadlineAt,
      firstKickoffAt: gwState?.firstKickoffAt ?? FIRST_KICKOFF,
    };
  }, [results.published, gwState, liveVersion, nowMs]);

  // ★ מספר המשתתפים מגיע מהשרת (`gameweek_state.entrants`) ולא
  //   מאורך הרשימה: לפני הנעילה `entries` מחזירה רק את ההגשה של
  //   הקורא, ולכן הלובי היה מציג "1 משתתף" גם כשיש חמישים.
  const entrantCount = gwState?.managers ?? gwState?.entrants ?? listEntries(gwCode()).length;

  /* ★ סדר ההצהרות כאן אינו סגנוני.
     `growthCtx` קורא את שתי ההגשות, ולכן הן חייבות להיות מוצהרות
     לפניו. קודם הן היו אחריו — ו-`const` ב-TDZ הפיל את הרינדור
     הראשון ב-ReferenceError, כלומר מסך לבן. אל תזיזו את הבלוק הזה
     מתחת ל-`growthCtx`. */
  const hasRealResults = results.published && Object.keys(results.performances).length > 0;

  // ★ שכבת ה"נעילה": יש הגשה רשמית או שאין. כל עוד אין, המסך עורך את
  // הטיוטה. ברגע שיש — SquadPicker לא מוצג יותר, LockedLineup כן.
  const entryFull = findMyEntry(gwCode(), 'full', userId);
  const entryFive = findMyEntry(gwCode(), 'five', userId);
  const entryByMode: Record<Mode, LineupEntry | undefined> = { full: entryFull, five: entryFive };




  /**
   * שני הכרטיסים בלובי. המצב נגזר מאותם מקורות שכבר קיימים —
   * הטיוטה, ההגשה, והתוצאות. אין כאן state חדש.
   */
  /* ★ FOMO (db/65): כמה כבר בפנים — אותו מקור ללובי, למצבים ולמסך הבנייה. */
  const pulse = usePulse(gwCode());

  const lobbyModes: LobbyMode[] = useMemo(() => (['five', 'full'] as const).map((m) => {
    const e = entryByMode[m];
    const draft = luByMode[m];
    const size = rulesByMode[m].constraints.lineupSize;
    const filled = draft.lineup.slots.filter((s) => s.playerId).length;
    const scored = e && hasRealResults;
    return {
      id: m,
      title: t(`mode.${m}.title` as DictKey),
      tagline: t(`mode.${m}.tag` as DictKey),
      state: scored ? 'scored' : e ? 'submitted' : filled > 0 ? 'draft' : 'empty',
      points: scored
        ? scoreLineup(e!.lineup, results.performances, results.outcomes, rulesByMode[m],
                      { validate: false }).totalPoints
        : undefined,
      filled,
      size,
      /* ★ D07: מי שעוד לא התחיל אף הרכב במחזור — DUBID 5 מומלץ לסיבוב הראשון. */
      recommended: m === 'five' && !entryFull && !entryFive
        && luByMode.five.lineup.slots.every((sl) => !sl.playerId)
        && luByMode.full.lineup.slots.every((sl) => !sl.playerId),
      entrants: pulseCounts(pulse, m)?.managers,
    } as LobbyMode;
  }), [entryByMode, luByMode, rulesByMode, hasRealResults, results, t, entryFull, entryFive, pulse]);

  /* ★ D07: משתמש חוזר עם טיוטה פתוחה במצב אחד בלבד — זה המצב שנפתח. פעם אחת. */
  const resumed = useRef(false);
  useEffect(() => {
    if (resumed.current || !booted || !luByMode.full.hydrated || !luByMode.five.hydrated) return;
    const started = (['five', 'full'] as const).filter((m) =>
      !entryByMode[m] && luByMode[m].lineup.slots.some((sl) => sl.playerId));
    if (started.length === 1) setMode(started[0]);
    resumed.current = true;
  }, [booted, entryByMode, luByMode]);

  /**
   * ★ המדדים בפס העליון של הלובי.
   *
   * המקום מגיע מ-`buildLeaderboard` — אותו צינור בדיוק שמזין את
   * מסך הדירוג. זה לא חיסכון בקוד אלא נכונות: לובי שמחשב דירוג
   * בעצמו יראה, ביום שבו שובר שוויון יכריע, מספר אחר מהטבלה.
   *
   * מחושב רק כשיש תוצאות. לפני זה `undefined`, והלובי מציג מקף.
   */
  /* ★ ניקוד זמני: גם לפני הפרסום, אם כבר יש ביצועים — הדירוג מסומן "זמני". */
  const hasAnyScores = Object.keys(results.performances).length > 0;
  const myStanding = useMemo(() => {
    if (!hasAnyScores) return { rank: undefined, points: undefined };
    let best: { rank: number; points: number } | undefined;
    for (const m of ['five', 'full'] as const) {
      const mine = entryByMode[m];
      if (!mine) continue;
      const rows = buildLeaderboard({
        entries: listEntries(gwCode(), m),
        performances: results.performances,
        outcomes: results.outcomes,
        rules: rulesByMode[m],
        userId,
      });
      const row = rows.find((r) => r.isMe);
      if (!row) continue;
      // כשיש שתי הגשות מציגים את החזקה. הלובי הוא כרזה, לא דוח.
      if (!best || row.score.totalPoints > best.points) {
        best = { rank: row.rank, points: row.score.totalPoints };
      }
    }
    return { rank: best?.rank, points: best?.points };
  }, [hasAnyScores, entryByMode, results, rulesByMode, userId]);

  /* ★ המחזור הקודם — מההיסטוריה של המשתמש (נשמרת, לא נמחקת). */
  const [prevRound, setPrevRound] = useState<{ number: number; points: number | null; rank: number | null } | null>(null);
  useEffect(() => {
    let off = false;
    if (!identity?.id) return;
    void myProfile().then((p) => {
      if (off || !p) return;
      const rows = p.history.filter((h) => h.gwNumber < lobbyGameweek.number && h.points !== null);
      if (!rows.length) { setPrevRound(null); return; }
      const top = Math.max(...rows.map((h) => h.gwNumber));
      const best = rows.filter((h) => h.gwNumber === top)
        .sort((a, b) => (b.points ?? 0) - (a.points ?? 0))[0];
      setPrevRound({ number: best.gwNumber, points: best.points, rank: best.rank });
    });
    return () => { off = true; };
  }, [identity?.id, lobbyGameweek.number, results.published]);

  const roundBrief = useMemo(() => describeRound({
    number: lobbyGameweek.number,
    submissionOpen: lobbyGameweek.status === GameweekStatus.Open,
    published: results.published,
    nowMs,
    deadlineAt: lobbyGameweek.deadlineAt,
    firstKickoffAt: lobbyGameweek.firstKickoffAt,
    hasSubmitted: !!entryFull || !!entryFive,
    fixturesTotal: gwState?.fixturesTotal,
    fixturesFinal: gwState?.fixturesFinal,
    fixturesLive: gwState?.fixturesLive,
    myPoints: myStanding.points,
    myRank: myStanding.rank,
    previous: prevRound,
  }), [lobbyGameweek, results.published, nowMs, entryFull, entryFive, gwState, myStanding, prevRound, locale]);

  /** לוח המשחקים כפי שהלובי צריך אותו — בלי לחשוף לו את מבנה הדאטה. */
  const lobbyFixtures: LobbyFixture[] = useMemo(
    () => FIXTURES.map((f) => ({
      id: f.id,
      homeTeamId: f.homeTeamId,
      awayTeamId: f.awayTeamId,
      homeShort: TEAM_BY_ID.get(f.homeTeamId)?.short ?? f.homeTeamId,
      awayShort: TEAM_BY_ID.get(f.awayTeamId)?.short ?? f.awayTeamId,
      dayLabel: f.dayLabel,
      timeLabel: kickoffTimeLabel(f.kickoff, f.timeConfirmed),
      score: fixtureScore(f.id),
    })),
    [liveVersion],
  );

  const leagueCount = myLeagues(userId).length;

  const entry = entryByMode[mode];

  /** ★ U01: מצב המחזור כפי שמסך הבנייה מציג אותו. */
  const roundUse: RoundUse = roundBrief.step === 'open'
    ? (entry ? 'submitted' : 'build')
    : roundBrief.step;

  /** השחקנים שלי (טיוטה או הגשה) לפי קבוצה — לסימון בלוח המשחקים. */
  const myPicksByTeam: PicksByTeam = useMemo(() => {
    const out: PicksByTeam = {};
    for (const sl of (entry ? entry.lineup : lu.lineup).slots) {
      if (!sl.playerId || !sl.teamId) continue;
      const nm = pool.find((p) => p.id === sl.playerId)?.nameShort ?? '';
      (out[sl.teamId] ??= []).push(nm);
    }
    return out;
  }, [entry, lu.lineup, pool]);

  const statusByMode: Record<Mode, GameStatus> = {
    full: computeGameStatus({
      hasSubmission: !!entryFull, resultsPublished: results.published,
      filled: luFull.filled, isComplete: luFull.isComplete,
    }),
    five: computeGameStatus({
      hasSubmission: !!entryFive, resultsPublished: results.published,
      filled: luFive.filled, isComplete: luFive.isComplete,
    }),
  };
  const status = statusByMode[mode];

  /**
   * ★ מהגשה לכרטיס.
   *
   * הכרטיס מדבר בשמות ובקיצורים, לא במזהים. התרגום קורה כאן
   * ולא בתוך `revealCard.ts`, כי המחולל צריך להישאר טהור —
   * הוא מצייר, הוא לא יודע מה זה `P305`.
   */
  const buildReveal = (saved: LineupEntry): RevealCardData => {
    const t = modeTheme(saved.mode);
    const filled = saved.lineup.slots.filter((sl) => sl.playerId);

    return {
      mode: saved.mode,
      gameweekLabel: localizedRoundLabel(GAMEWEEK.label, GAMEWEEK.number),
      leagueLabel: pickDisplayName({ he: LEAGUE.nameHe, en: LEAGUE.nameEn }, activeLocale()),
      userName: saved.displayName || tr('shell.coach'),
      lineup: filled.map((sl) => {
        const p = pool.find((x) => x.id === sl.playerId);
        return {
          name: p?.nameShort ?? sl.playerId,
          teamShort: TEAM_BY_ID.get(sl.teamId)?.short ?? '',
          teamId: sl.teamId,
          position: sl.position,
          shirt: PLAYERS.find((x) => x.id === sl.playerId)?.shirt ?? null,
          isCaptain: !!sl.isCaptain,
        };
      }),
      formation: saved.mode === 'full' ? saved.lineup.formation : undefined,
      /* תקציב רק במצב שבו יש תקציב. "0M" בדוביד 11 הוא מספר
         שמסביר משהו שלא קיים. */
      spent: t.budget === null
        ? undefined
        : filled.reduce((sum, sl) => sum + (priceById.get(sl.playerId) ?? 0), 0),
      deadlineLabel: deadlineLabel(lobbyGameweek.deadlineAt),
      entrants: entrantCount || undefined,
      /* ★ המכפיל מגיע מהחוקים החיים של המצב, כולל מה שהאדמין
         שינה — ולא מהמספר 3 שהיה כתוב ביד בתוך המחולל. */
      captainMultiplier: rulesByMode[saved.mode].captain.multiplier,
      url: SITE_URL,
      urlLabel: 'DUBID.DUBELTEAM.COM',
      ctaLine: contentText('share.cta'),
    };
  };

  const [showSaveModal, setShowSaveModal] = useState(false);
  const [showFixtures, setShowFixtures] = useState(false);

  /**
   * ★ כרטיס ה"הנה ההרכב שלי" — מופיע פעם אחת, מיד אחרי ההגשה.
   *
   * `null` = לא מוצג. הוא לא נשמר בשום מקום ולא חוזר: מסך
   * שיתוף שרודף הורג את המוצר, לא את השיתוף.
   */
  const [reveal, setReveal] = useState<RevealCardData | null>(null);
  /**
   * ★ לאן חוזרים כשסוגרים את כרטיס השיתוף.
   *
   * מיד אחרי ההגשה — למסך הכרטיס, כי זה ההמשך הטבעי של הזרימה.
   * אבל מאז שאפשר לפתוח את הכרטיס **גם** ממסך ההרכב הנעול, אותה
   * שורה הייתה זורקת את מי שרק רצה לשתף אל מסך "עוד אין תוצאות
   * למחזור" — כלומר מענישה אותו בדיוק על הפעולה שרצינו.
   */
  const [revealBack, setRevealBack] = useState<string | null>(null);
  /** ★ רגע הנעילה, לפני כרטיס השיתוף. */
  const [locking, setLocking] = useState<RevealCardData | null>(null);

  /**
   * ★ כרטיס המנוי. `null` = לא מוצג.
   *
   * הוא לא נשמר בשום מקום ולא חוזר מעצמו אחרי הפעם הראשונה —
   * ראו `shouldOfferPass`. אחר כך הוא זמין תמיד מ"החשבון שלי".
   */
  const [pass, setPass] = useState<PassCardData | null>(null);
  const [passBusy, setPassBusy] = useState(false);
  const [hasPass, setHasPass] = useState<boolean | null>(null);

  /**
   * בונה את הכרטיס. מנפיק מפתח חדש בשרת ומרכיב את מה שמצויר.
   *
   * ★ המפתח מונפק **בלחיצה** ולא בטעינת המסך.
   *   הנפקה מבטלת את המפתח הקודם (מפתח פעיל אחד למשתמש), ולכן
   *   הנפקה אוטומטית בכל כניסה הייתה הורגת בשקט את הכרטיס
   *   ששמור אצל המשתמש בגלריה.
   */
  const openPass = (source: 'submit' | 'account' | 'nudge') => {
    if (passBusy) return;
    setPassBusy(true);
    void issueGuestPass()
      .then((p) => {
        const entry = entryFive ?? entryFull;
        setPass({
          pretty: p.pretty,
          link: passLink(p.code),
          userName: p.displayName || displayName || tr('shell.coach'),
          teamName: entry?.teamName ?? null,
          issuedLabel: tr('shell.pass.issued', {
            date: new Date().toLocaleDateString(INTL_TAG[activeLocale()], {
              day: '2-digit', month: '2-digit', year: 'numeric', timeZone: 'Asia/Jerusalem',
            }),
          }),
          urlLabel: 'DUBID.DUBELTEAM.COM',
        });
        setHasPass(true);
        setPassSource(source);
        try { localStorage.setItem(PASS_OFFERED_KEY, '1'); } catch { /* מצב פרטי */ }
      })
      .catch(() => {
        /* ★ כישלון כאן לא מקפיץ שגיאה על מסך שהמשתמש לא ביקש.
           אם ההנפקה נכשלה מיד אחרי הגשה, הוא פשוט לא רואה את
           ההצעה — וההרכב שלו נשמר בדיוק כמו קודם. */
      })
      .finally(() => setPassBusy(false));
  };

  const [passSource, setPassSource] = useState<'submit' | 'account' | 'nudge'>('submit');

  /*
   * ★★ קישור חזרה: `#k=` בכתובת ★★
   *
   * זה מה שהופך את התמונה ששמורה בגלריה לכניסה בלחיצה אחת.
   * המשתמש סורק את ה-QR, הדפדפן נפתח, והמפתח נפדה לפני
   * שהוא רואה מסך אחד.
   *
   * ★ רץ פעם אחת בלבד (`[]`), ו-`passFromUrl` מנקה את הכתובת
   *   מיד. בלי הניקוי המפתח היה נשאר בשורת הכתובת ובהיסטוריה.
   */
  /*
   * ★★ שגיאת OAuth שחזרה בכתובת ★★
   *
   * ספק שמסרב לא זורק שגיאה — הוא **מחזיר** לכתובת עם
   * `?error=...`. בלי לקרוא אותה, המשתמש נוחת בלובי כאילו כלום
   * לא קרה, מנסה שוב, ומקבל בדיוק אותו כלום. זו הדרך הבטוחה
   * לגרום למישהו לוותר על התחברות.
   */
  useEffect(() => {
    const err = oauthErrorFromUrl();
    if (err) window.alert(tr('shell.auth.failed', { err }));
  }, []);

  useEffect(() => {
    const key = passFromUrl();
    if (!key) return;
    void redeemAccessCode(key)
      .then((r) => {
        if (r.ok) { window.location.reload(); return; }
        window.alert(r.error === 'TOO_MANY_ATTEMPTS'
          ? tr('shell.key.tooMany')
          : tr('shell.key.invalid'));
      })
      .catch(() => {
        window.alert(tr('shell.key.network'));
      });
  }, []);

  /*
   * ★ האם כבר יש מפתח — נבדק פעם אחת, ורק לאורחים.
   *   משתמש רשום נכנס עם המייל שלו; שאלה על מפתח היא בשבילו
   *   רעש על בעיה שאין לו.
   */
  useEffect(() => {
    if (identity?.isGuest === false) { setHasPass(false); return; }
    if (!identity) return;
    void passState().then((st) => setHasPass(st.has));
  }, [identity?.id, identity?.isGuest]);
  const [showAccount, setShowAccount] = useState(false);

  const goToMode = (m: Mode) => {
    setMode(m);
    /* ★ D08: מחזור נעול בלי הגשה — אין מה לבנות; המחזור עצמו (תוצאות,
       דירוג, טבלה) הוא המקום. */
    if (!entryByMode[m] && !isSubmissionOpen(lobbyGameweek, nowMs)) { setTab('leaderboard'); return; }
    setTab(statusByMode[m] === 'finished' ? 'card' : 'lineup');
  };

  /**
   * ★ CF-04 (Connected Football): a FAN LIFE card may name a format (`format=five|full|any`) and a round (`gw=`).
   *   Applied once, after the boot, and only once the league question is settled (no switch pending, no ask open).
   *   Never a reason to fail the landing: an unknown/closed format or a changed round lands on what is open now,
   *   with one short line saying so.
   */
  const [incoming, setIncoming] = useState<IncomingState>(incomingState());
  useEffect(() => subscribeIncoming(() => setIncoming(incomingState())), []);
  const [landingNotes, setLandingNotes] = useState<string[]>([]);
  const landed = useRef(false);
  useEffect(() => {
    if (landed.current || !booted) return;
    const landing = incomingLanding();
    if (!landing) { landed.current = true; return; }
    if (incoming.kind !== 'none') return;   // a switch, a question or a retry is still open
    landed.current = true;
    resumed.current = true;                  // the card's format wins over "resume the draft"
    void (async () => {
      let all = knownLeagues();
      if (!all) { const r = await fetchLeaguesResult(); all = r.ok ? r.leagues : null; }
      const sel = selectedLeague();
      const active = all ? (all.find((x) => (sel ? x.code === sel : x.primary)) ?? null) : null;
      clearIncomingLanding();
      if (landing.league && active && landing.league !== active.code) return;   // the card was about another league
      const plan = planLanding(landing, active ?? {
        currentGameweek: currentGameweekCode() || null, round: lobbyGameweek.number, status: lobbyGameweek.status, formats: null,
      });
      if (plan.mode) goToMode(plan.mode);
      setLandingNotes(plan.notes.map(landingNoteText));
    })();
  }, [booted, incoming]);

  const screens: Record<string, ReactNode> = {
    // ★ הלובי החליף את HomeScreen. הוא לא "עוד מסך בית" — הוא
    //   נקודת ההחלטה: שעון, שני מצבים, וכל השאר בשקט מתחת.
    home: (
      <Lobby
        gameweek={lobbyGameweek}
        nowMs={nowMs}
        modes={lobbyModes}
        displayName={displayName}
        entrants={entrantCount}
        leagueCount={leagueCount}
        myRank={myStanding.rank}
        myPoints={myStanding.points}
        roundBrief={roundBrief}
        roundCode={gwCode()}
        pulse={pulse}
        fixtures={lobbyFixtures}
        onPlay={goToMode}
        onLeagues={() => setTab('arena')}
        onLeaderboard={() => setTab('leaderboard')}
        onAccount={() => setShowAccount(true)}
        identity={identity}
        nudge={
          shouldNudge({
            /* ★ `=== true` ולא `!== false`: כל עוד הזהות לא
               נטענה אנחנו לא יודעים, ומי שלא יודע לא מנדנד.
               הצעת הרשמה למשתמש רשום היא הדבר שגרם ל"רשום לי
               שהחשבון כבר קיים". */
            isGuest: identity?.isGuest === true,
            // ★ "יש מה לאבד" = הגשתי באחד משני המצבים.
            hasSubmitted: !!entryFive || !!entryFull,
            published: results.published,
            gameweekNumber: GAMEWEEK.number,
            dismissedForGameweek: readDismissed(),
          }) ? (
            <RegisterNudge
              gameweekNumber={GAMEWEEK.number}
              published={results.published}
              onOpen={() => setShowAccount(true)}
            />
          ) : undefined
        }
        gameweekNumber={lobbyGameweek.number}
      />
    ),
    /**
     * ★ מסך בניית ההרכב הוא עמודה בגובה קבוע, לא דף שנגלל.
     *
     * ה-`min-h-0` על העמודה ועל אזור ה-SquadPicker הוא מה שמאפשר
     * ל-flex לכווץ אותם. בלעדיו ילד עם תוכן גבוה דוחף את העמודה
     * מעבר למסך — וזה בדיוק מה שדחף את המגרש מתחת לקפל.
     *
     * מה ירד מהמסך הזה בכוונה: רצועת המשחקים. היריבה כבר מופיעה
     * ליד כל שחקן בגיליון הבחירה, ושורה שלמה עבורה עלתה בגובה
     * שהמגרש צריך יותר.
     */
    lineup: (
      <div data-no-promo="" className="flex h-full min-h-0 flex-col pt-[env(safe-area-inset-top)] lg:pt-0">
        <ModeSwitch mode={mode} onChange={setMode} />
        {/* ★ U01: לאיזה מחזור בונים, עד מתי, ומה אחריו — תמיד גלוי, לא רק ב-T-12. */}
        <RoundBar
          use={roundUse}
          roundNumber={lobbyGameweek.number}
          roundCode={gwCode()}
          deadlineAt={lobbyGameweek.deadlineAt}
          nowMs={nowMs}
          fixturesCount={FIXTURES.length}
          saving={!entry ? lu.saving : false}
          savedAt={!entry ? lu.savedAt : null}
          saved={!entry ? lu.savedCurrent : false}
          saveError={!entry ? lu.saveError : false}
          onRetrySave={lu.retrySave}
          picked={lu.filled}
          entrants={pulseCounts(pulse, mode)?.managers}
          onOpenFixtures={() => setShowFixtures(true)}
        />
        <div className="flex min-h-0 flex-1">
        <div className="flex min-h-0 min-w-0 flex-1 flex-col">
        {entry ? (
          <LockedLineup
            lineup={entry.lineup}
            pool={pool}
            teams={teams}
            score={scoringVisible(results)
              ? scoreLineup(entry.lineup, results.performances, results.outcomes, rules, { validate: false })
              : undefined}
            live={scoringIsLive(results)}
            gameweekLabel={GAMEWEEK.label}
            gameweekNumber={GAMEWEEK.number}
            submittedAt={entry.submittedAt}
            onUnlock={!results.published ? () => {
              if (window.confirm(tr('shell.unlock.confirm'))) {
                void deleteEntry(entry.id).catch((e: unknown) => {
                  window.alert(errorMessageHe(e instanceof Error ? e.message : 'NETWORK'));
                });
              }
            } : undefined}
            onViewCard={scoringVisible(results) ? () => setTab('card') : undefined}
            /* ★ אותו כרטיס בדיוק שקפץ אחרי ההגשה, לפי דרישה.
               `buildReveal` מקבל את ההגשה השמורה, ולכן הכרטיס
               תמיד מציג את מה שבאמת נעול — ולא טיוטה שנערכה
               מאז במסך אחר. */
            onShare={() => { setRevealBack('lineup'); setReveal(buildReveal(entry)); }}
            mode={entry.mode}
          />
        ) : roundUse !== 'build' ? (
          /* ★ מחזור סגור בלי הגשה: לא מגרש ריק שאי אפשר להגיש ממנו, אלא מתי חוזרים ולאן הולכים. */
          <div className="min-h-0 flex-1 overflow-y-auto">
            <div className="mx-auto w-full max-w-lg pb-6 pt-4 text-center">
              <h2 className="font-press text-[22px] font-black text-chalk">{t('round.closedTitle', { n: lobbyGameweek.number })}</h2>
              <p className="mx-6 mt-1 text-[13px] leading-snug text-chalk-2">{t('round.closedBody')}</p>
              <div className="mt-3 text-start"><NextRoundCard code={gwCode()} nowMs={nowMs} /></div>
              <button type="button" onClick={() => setTab('leaderboard')}
                      className="tap mt-4 min-h-[44px] rounded-full bg-gradient-to-b from-gold-light to-gold px-7 font-poster text-[14px] text-gold-ink">
                {t('round.closedCta')}
              </button>
            </div>
          </div>
        ) : (
          <div className="relative flex min-h-0 flex-1 flex-col">
            {mode === 'full' && resolved.isDemo && capacityIssue && (
              <DemoBanner message={formatIssue(capacityIssue, locale)} size={fullRules.constraints.lineupSize} />
            )}

            {/* ★★ אסור לערוך לפני שהטיוטה חזרה. ★★
                המסך היה מרנדר הרכב ריק ומאפשר לבחור בו — וכשהטיוטה
                מהשרת הגיעה שנייה אחר כך, היא דרסה את הבחירה בשקט.
                המשתמש ראה את השחקן שבחר נעלם, בלי הסבר. */}
            {!lu.hydrated && <LineupLoading failed={lu.loadFailed} />}

            <div className={lu.hydrated ? 'contents' : 'pointer-events-none opacity-40'}>
            <SquadPicker
              key={mode}
              lineup={lu.lineup}
              pool={pool}
              teams={teams}
              rules={rules}
              onAssign={(slotNo, player) => lu.assign(slotNo, player)}
              onClear={lu.clear}
              onCaptain={lu.setCaptain}
              onVice={lu.setVice}
              onFormation={lu.setFormation}
              droppedNames={lu.lastDropped
                .map((id) => pool.find((p) => p.id === id)?.nameShort)
                .filter((n): n is string => !!n)}
              onSubmit={() => { if (!overBudget) setShowSaveModal(true); }}
              opponentShortByTeam={opponentShortByTeam}
              opponentLongByTeam={opponentLongByTeam}
              pricing={mode === 'five'}
              budget={mode === 'five' ? DUBID_5X5_BUDGET : undefined}
              mode={mode}
              /* ★ H04: העתקה מהמחזור הקודם — כבויה: בלי שינוי בלוח המגרש (החלטת בעלים 27.10).
                 להפעלה: copyFromGw={!entry && userId && roundUse === 'build' ? gwCode() : undefined} */
              onReplaceDraft={lu.replaceDraft}
            />
            </div>
          </div>
        )}
        </div>
        {/* ★ דסקטופ: יש מקום — הלוח עומד לצד המגרש, בלי ללחוץ. */}
        <aside aria-label={t('round.fixtures')}
               className="hidden w-[22rem] shrink-0 overflow-y-auto overscroll-contain border-s border-gold/15 py-3 lg:block">
          <FixturesBoard roundNumber={lobbyGameweek.number} roundCode={gwCode()} fixtures={FIXTURES} picks={myPicksByTeam} />
        </aside>
        </div>
        {showFixtures && (
          <FixturesSheet roundNumber={lobbyGameweek.number} roundCode={gwCode()} fixtures={FIXTURES}
                         picks={myPicksByTeam} onClose={() => setShowFixtures(false)} />
        )}
        {showSaveModal && (
          <SaveEntryModal
            onCancel={() => setShowSaveModal(false)}
            onSaved={(saved) => {
              setShowSaveModal(false);
              /* ★ הכרטיס נבנה מההגשה שחזרה מהשרת, ולא מהטיוטה
                 שעל המסך. השרת הוא זה שקובע מה נשמר בפועל —
                 ואם הוא חתך משהו, הכרטיס צריך להראות את מה
                 שנשמר, לא את מה שביקשנו. */
              setRevealBack('card');
              setLocking(buildReveal(saved));
            }}
            mode={mode}
            userId={userId}
            lineup={lu.lineup}
            priceById={priceById}
          />
        )}
      </div>
    ),
    card: (
      <>
        <ModeSwitch mode={mode} onChange={setMode} />
        <CardScreen
          lineup={entry ? entry.lineup : lu.lineup}
          pool={pool}
          teams={teams}
          rules={rules}
          ready={entry ? true : lu.isComplete}
          entry={entry}
        />
      </>
    ),
    arena: (
      <Arena
        userId={userId}
        displayName={displayName ?? ''}
        rulesByMode={rulesByMode}
        origin={SITE_URL}
      />
    ),
    board: <PublicBoard rulesByMode={rulesByMode} userId={userId} />,
    leaderboard: <PublicBoard rulesByMode={rulesByMode} userId={userId} />,
    rules: <RulesScreen rulesByMode={rulesByMode} />,
  };

  return (
    <>
    {/* ★ מסך הפתיחה מרונדר **מעל** האפליקציה, לא במקומה.
        כך העלייה של הלובי, טעינת הפונטים והתמונות קורות מתחתיו
        בזמן שהלוגו מצייר את עצמו — ומה שנחשף אחרי הדהייה כבר
        מוכן. מסך פתיחה שמעכב את הרינדור הוא מסך שמבזבז את הזמן
        שהוא אמור לכסות. */}
    {!splashGone && (
      <Splash
        ready={booted}
        onDone={() => setSplashGone(true)}
        seasonLabel={`${leagueName} · ${LEAGUE.season}`}
      />
    )}
    {/* ★ שער הליגות — אחרי מסך הפתיחה; רק כשיש יותר מליגה אחת. */}
    {(splashGone || loadFailed) && <LeagueGateHost />}
    {/* ★ D07/D13: קישור הזמנה `/l/CODE` — תצוגה מקדימה מהשרת, ואז הצטרפות. */}
    <InviteSheet ready={booted && splashGone} userId={userId} displayName={displayName ?? ''}
                 onJoined={(m) => { setMode(m); setTab('arena'); }} />
    {landingNotes.length > 0 && (
      <div role="status" className="landing-note"
        style={{ position: 'fixed', insetInline: 12, insetBlockStart: 'calc(env(safe-area-inset-top, 0px) + 10px)', zIndex: 69, display: 'flex', gap: 8, alignItems: 'center', justifyContent: 'center', padding: '8px 12px', background: 'var(--ink, #111)', color: 'var(--paper, #fff)', maxWidth: 460, marginInline: 'auto', borderRadius: 12 }}>
        <span>{landingNotes.join(' ')}</span>
        <button type="button" style={{ minHeight: 44, minWidth: 44 }} aria-label={t('landing.close')} onClick={() => setLandingNotes([])}>✕</button>
      </div>
    )}
    {loadFailed && (
      <LeagueLoadError busy={retrying}
        onRetry={() => { setRetrying(true); void bootOnce(true).finally(() => setRetrying(false)); }} />
    )}
    <AppShell
      // רק מסך הבנייה מנהל גובה בעצמו. שאר המסכים נגללים כרגיל.
      // ★ שני המצבים של מסך ההרכב הם עמודה בגובה קבוע.
      // קודם `fill` היה דולק רק בבנייה, ולכן המסך הנעול נגלל —
      // וזה מה שדחף את המגרש מתחת לקפל אחרי ההגשה.
      fill={tab === 'lineup'}
      items={navItems}
      activeId={tab}
      onSelect={setTab}
      /*
       * ★ הכותרת מדברת על המסך שהמשתמש נמצא בו.
       *
       * קודם היא הציגה תמיד "דוביד שוויצר" ומונה שחקנים —
       * גם במסך החוקים, גם בזירה, גם בדירוג. מונה `3/11` מעל
       * טבלת זירה הוא רעש: הוא לא נכון לשום דבר שבמסך.
       *
       * בלובי אין כותרת בכלל. הלובי כבר מציג לוגו, שם ושעון,
       * ופס כותרת מעליו היה חוזר על אותו מידע פעמיים.
       */
      header={
        tab === 'home' ? undefined : (
          /* ★ נייד: במסך הבנייה הכותרת חוזרת על פס המחזור ושורת הבקרה (ליגה·מחזור·0/11)
             ולוקחת ~60px מהמגרש — בטלפון נמוך זה מה שגרם לשורות להתנגש. */
          <div className={tab === 'lineup' ? 'hidden lg:block' : undefined}>
          <AppHeader
            title={t(SCREEN_TITLE[tab] ?? 'lobby.brand')}
            subtitle={
              <span className="flex items-center gap-2">
                <span>{leagueName} · {localizedRoundLabel(GAMEWEEK.label, GAMEWEEK.number)}</span>
                {(tab === 'lineup' || tab === 'card') && <GameStatusBadge status={status} />}
              </span>
            }
            right={
              // המונה רלוונטי רק כשבונים הרכב.
              tab === 'lineup' && !entry ? (
                <div className="text-end">
                  <div className="num text-2xl text-gold">
                    {lu.filled}/{rules.constraints.lineupSize}
                  </div>
                  <div className="text-[11px] text-chalk-dim">{t('common.players')}</div>
                </div>
              ) : undefined
            }
          />
          </div>
        )
      }
    >
      <ConnectionStrip />
      {screens[tab]}
      {showAccount && (
        <AccountSheet
          onClose={() => setShowAccount(false)}
          onShowPass={() => { setShowAccount(false); openPass('account'); }}
          hasPass={hasPass === true}
        />
      )}
      {pass && (
        <PassSheet
          data={pass}
          source={passSource}
          gameweekCode={gwCode()}
          onClose={() => setPass(null)}
        />
      )}
      {locking && <LockMoment data={locking} onDone={() => { setLocking(null); setReveal(locking); }} />}
      {reveal && (
        <RevealShare
          data={reveal}
          onClose={() => {
            setReveal(null);
            if (revealBack && revealBack !== tab) setTab(revealBack);

            /*
             * ★★ הרגע. ★★
             *
             * המשתמש בדיוק נעל הרכב וסגר את כרטיס השיתוף. יש לו
             * עכשיו משהו שהוא בנה, והוא עוד לא עשה כלום כדי
             * להגן עליו — וזו בדיוק הסיבה שההצעה באה **עכשיו**
             * ולא בכניסה לאתר.
             *
             * `revealBack === 'card'` = הכרטיס נפתח מיד אחרי
             * הגשה, ולא מכפתור השיתוף במסך ההרכב. פתיחה ידנית
             * אינה הרגע הזה, ולא מזמינה שום דבר.
             */
            if (revealBack === 'card'
                && shouldOfferPass({
                  isGuest: identity?.isGuest === true,
                  hasSubmitted: true,
                  offeredBefore: passOfferedBefore(),
                  hasPass: hasPass === true,
                })) {
              openPass('submit');
            }
            setRevealBack(null);
          }}
        />
      )}
    </AppShell>
    </>
  );
}

/**
 * ★ הפס שמופיע רק כשמשהו לא בסדר — ואומר **מה** לא בסדר.
 *
 * הגרסה הראשונה כתבה "אין חיבור לשרת" בכל מקרה. זו ההודעה הכי
 * מתסכלת שאפשר לתת: היא נכונה תמיד ולא עוזרת אף פעם. ברוב
 * המקרים אין שום בעיית רשת — המיגרציה לא רצה, הסכימות לא
 * חשופות, או כניסת אורחים כבויה. שלוש בעיות, שלושה תיקונים,
 * ואותה הודעה חסרת תועלת.
 *
 * עכשיו `errorCode` מבדיל ביניהן (ראו `store.ts`), והפס מציג את
 * ההוראה עצמה. למי שזה לא רלוונטי — הפס פשוט לא מופיע.
 */
function ConnectionStrip() {
  const { t } = useI18n();
  const [, tick] = useState(0);
  useEffect(() => subscribeToStore(() => tick((n) => n + 1)), []);
  const { live, loading, error } = storeStatus();
  if (live || loading) return null;

  // ★ תקלת תשתית מוצגת כהוראה, לא כאזהרה אדומה.
  //   אדום אומר "משהו נשבר"; כאן משהו פשוט עוד לא הוגדר.
  const setup = error === 'MIGRATION_MISSING'
    || error === 'SCHEMA_NOT_EXPOSED'
    || error === 'ANON_DISABLED'
    || error === 'NO_PERMISSION'
    || error === 'BAD_KEY';

  return (
    <div
      role="status"
      className={`mx-3 mt-2 rounded-xl border px-3 py-2 text-[11.5px] font-bold ${
        setup
          ? 'border-armband/40 bg-armband/10 text-armband'
          : 'border-flare/35 bg-flare/10 text-flare'
      }`}
    >
      <div className="flex items-center gap-2">
        <span aria-hidden>{setup ? '⚙' : '●'}</span>
        <span className="min-w-0 flex-1 leading-snug">
          {errorMessageHe(error ?? 'NETWORK')}
        </span>
        <button
          type="button"
          onClick={() => { void hydrate(gwCode(), true); }}
          className="shrink-0 underline underline-offset-2"
        >
          {t('shell.conn.retry')}
        </button>
      </div>
      {setup && (
        <div className="mt-1 ps-5 text-[10.5px] font-normal opacity-80">
          {t('shell.conn.local')}
          {' '}
          <a href="#admin" className="underline underline-offset-2">{t('shell.conn.check')}</a>
        </div>
      )}
    </div>
  );
}

/* ================================================================== */
/* מתג מצב משחק — הרכב מלא / 5 על 5, אותה תשתית משני צדי המתג          */
/* ================================================================== */

function ModeSwitch({ mode, onChange }: { mode: Mode; onChange: (m: Mode) => void }) {
  const { t } = useI18n();
  return (
    // shrink-0: המחליף הוא כרום ולא תוכן. בלי זה הוא מתחרה
    // עם המגרש על הגובה שנשאר.
    <div className="mx-3 mt-2 flex shrink-0 gap-1.5 rounded-full bg-night-2 p-1 edge-gold">
      {(['full', 'five'] as const).map((m) => (
        <button
          key={m}
          onClick={() => onChange(m)}
          className={`tap flex-1 rounded-full py-1.5 text-[13px] font-black transition-colors duration-200 ease-brand ${
            mode === m
              ? 'bg-gradient-to-b from-gold-light to-gold text-gold-ink'
              : 'text-chalk-dim'
          }`}
        >
          {t(m === 'five' ? 'shell.mode.five' : 'shell.mode.full')}
        </button>
      ))}
    </div>
  );
}
/* ================================================================== */

function DemoBanner({ message, size }: { message: string; size: number }) {
  const { t } = useI18n();
  const [bodyA, bodyB] = splitAt(t('shell.demo.body', { size: '{size}' }), 'size');
  return (
    <div
      role="status"
      className="mx-3 mt-3 rounded-2xl border border-armband/30 bg-armband/10 px-4 py-3"
    >
      <div className="flex items-center gap-2 text-sm font-black text-armband">
        <span aria-hidden>▲</span> {t('shell.demo.title')}
      </div>
      <p className="mt-1 text-[13px] leading-snug text-chalk-2">
        {message} {bodyA}<span className="num">{size}</span>{bodyB}
      </p>
    </div>
  );
}

/* ================================================================== */
/* שמירת הרכב: שם תצוגה + קוד קסם, בדיוק כמו במשחק ה-5x5 המקורי         */
/* ================================================================== */

/**
 * ★★ המסך שבין "בניתי הרכב" ל"אני בליגה" ★★
 *
 * עד עכשיו הוא ביקש דבר אחד: שם תצוגה. זה עבד, וזה גם היה
 * הרגע הכי שטוח במוצר — טופס עם שדה אחד, בדיוק לפני הפעולה
 * הכי מרגשת בשבוע.
 *
 * עכשיו יש שני שמות, והם לא אותו דבר:
 *
 *   **שם המאמן**  — הזהות של האדם. "מאור".
 *   **שם הקבוצה** — הזהות של ההרכב. "שכונת התקווה".
 *
 * ★ למה זה משנה
 *
 * טבלה של שמות פרטיים היא רשימת אנשים. טבלה של שמות קבוצות
 * היא **ליגה**. זה ההבדל בין "מאור 74" לבין "שכונת התקווה 74",
 * ובכל משחק פנטזי מוצלח יש את שניהם — לא במקרה.
 *
 * ★ ולמה יש כפתור הגרלה
 *
 * שדה ריק שכתוב מעליו "שם הקבוצה" הוא מטלה, ורוב האנשים
 * יקלידו את שמם הפרטי או ידלגו. כפתור שמגריל שם מצחיק הופך
 * מטלה למשחק: מי שיש לו שם מוכן מקליד, ומי שאין לו לוחץ
 * פעמיים ובוחר את זה שהצחיק אותו. בשני המקרים הטבלה מקבלת שם.
 *
 * ★ שם הקבוצה אינו חובה. חובה נוספת לפני ההגשה היא חיכוך
 *   ברגע היחיד שבו אסור להוסיף חיכוך.
 */
export function SaveEntryModal({
  lineup, mode, userId, priceById, onSaved, onCancel,
}: {
  lineup: Parameters<typeof saveEntry>[4];
  mode: Mode;
  userId: string;
  /** להקפאת השווי ברגע ההגשה (§10). */
  priceById: Map<string, number>;
  onSaved: (entry: LineupEntry) => void;
  onCancel: () => void;
}) {
  const { t: tx } = useI18n();
  const [name, setName] = useState(() => storedDisplayName());
  const [team, setTeam] = useState('');
  /* ★ מונה ולא `Math.random()` בתוך רינדור: אקראיות שם הייתה
     מחליפה את ההצעה בכל פעימת שעון, בזמן שהמשתמש קורא אותה. */
  const [roll, setRoll] = useState(() => Math.floor(Math.random() * 997));
  const suggestion = useMemo(() => pickName(roll), [roll]);

  /**
   * ★ שלושה מצבים, ולא שניים.
   *
   * "שולח" חייב להיות מצב נפרד מ"מוכן": ההגשה עוברת בשרת,
   * ומשתמש שלוחץ פעמיים בזמן שהבקשה באוויר שולח שתי הגשות.
   *
   * "שגיאה" חייב להיות נראה: השרת דוחה הגשה אחרי הדדליין,
   * והמשתמש צריך לדעת **למה** ההרכב לא נשמר.
   */
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const t = modeTheme(mode);

  return (
    <div className="fixed inset-0 z-50 grid place-items-center bg-night/85 px-5 backdrop-blur-sm">
      <form
        className="w-full max-w-sm overflow-hidden"
        style={{ border: `3px double ${NP.rule}`, background: NP.paper }}
        onSubmit={(e) => {
          e.preventDefault();
          if (!name.trim() || busy) return;
          setBusy(true);
          setError(null);
          void (async () => {
            const ctx = { league_code: selectedLeague() ?? 'primary', mode, gameweek_code: gwCode() };
            try {
              await setDisplayName(name);
              track('lineup_submit_attempted', ctx);
              const saved = await saveEntry(
                name, gwCode(), mode, userId, lineup, priceById, team.trim());
              track('lineup_submitted', ctx);   // ★ רק אחרי אישור שרת
              reportDubidOutcome('lineup_submitted');   // shared layer (contract v9): fire-and-forget
              onSaved(saved);
            } catch (err) {
              const msg = err instanceof Error ? err.message : 'NETWORK';
              track('lineup_submit_failed', { mode, error_code: msg.replace(/[^A-Za-z0-9_]/g, '_').slice(0, 40) });
              setError(errorMessageHe(msg));
            } finally {
              setBusy(false);
            }
          })();
        }}
      >
        {/* פס הכותרת — בצבע המצב, כמו כל כתבה בעיתון */}
        <div
          className="px-3 py-1.5 text-center text-[11px] font-bold"
          style={{ background: t.accent, color: NP.paper, letterSpacing: 2 }}
        >
          {tx('shell.save.banner').split('').join(' ')}
        </div>

        <div className="px-4 pb-4 pt-3">
          <h2 className="font-press text-center text-[22px] font-black leading-tight"
              style={{ color: NP.ink, textShadow: MISREGISTER }}>
            {tx('shell.save.title')}
          </h2>
          <p className="pt-1 text-center text-[12px] leading-snug" style={{ color: NP.inkDim }}>
            {tx('shell.save.sub')}
          </p>

          <div className="mt-3" style={{ borderTop: `1px dotted ${NP.rule}` }} />

          {/* ---- שם המאמן ---- */}
          <label className="mt-3 block">
            <span className="text-[11px] font-bold tracking-[2px]" style={{ color: NP.gold }}>
              {tx('shell.save.coach')}
            </span>
            <input
              autoFocus
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder={tx('shell.save.coachPh')}
              disabled={busy}
              maxLength={20}
              className="font-press mt-1 w-full px-3 py-2 text-center text-[17px] font-bold
                         outline-none disabled:opacity-50"
              style={{ border: `1px solid ${NP.rule}`, background: NP.card, color: NP.ink }}
            />
          </label>

          {/* ---- שם הקבוצה ---- */}
          <label className="mt-3 block">
            <span className="flex items-baseline justify-between">
              <span className="text-[11px] font-bold tracking-[2px]" style={{ color: NP.gold }}>
                {tx('shell.save.team')}
              </span>
              <span className="text-[10px]" style={{ color: NP.inkFaint }}>{tx('shell.save.optional')}</span>
            </span>
            <input
              value={team}
              onChange={(e) => setTeam(cleanTeamName(e.target.value))}
              placeholder={suggestion}
              disabled={busy}
              maxLength={TEAM_NAME_MAX}
              className="font-press mt-1 w-full px-3 py-2 text-center text-[17px] font-bold
                         outline-none disabled:opacity-50"
              style={{ border: `1px solid ${NP.rule}`, background: NP.card, color: NP.ink }}
            />
          </label>

          {/* ★ שתי פעולות, ולא אחת: "תן לי שם" ממלא, "עוד אחד"
              מגלגל. משתמש שלוחץ פעם אחת ולא אהב צריך דרך לנסות
              שוב בלי למחוק ידנית.

              ★★ `min-w-0` על כפתור ההצעה, ולא רק `flex-1`.
              לפריט flex יש `min-width:auto`, ולכן שם הצעה ארוך
              מרחיב את הכפתור מעבר לרוחב המודל. המודל יושב בתוך
              `grid place-items-center`, שנמדד לפי התוכן — ולכן
              שורה אחת שגולשת דוחפת את **כל** החלון מחוץ למסך. */}
          <div className="mt-2 flex gap-2">
            <button
              type="button"
              disabled={busy}
              onClick={() => setTeam(suggestion)}
              className="tap min-w-0 flex-1 truncate px-2 py-1.5 text-[12px] font-bold"
              style={{ background: t.accent, color: NP.paper }}
            >
              {tx('shell.save.take', { suggestion })}
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={() => setRoll((n) => n + 1)}
              aria-label={tx('shell.save.another')}
              className="tap shrink-0 px-3 py-1.5 text-[12px] font-bold"
              style={{ border: `1px solid ${NP.rule}`, color: NP.inkDim }}
            >
              {tx('shell.save.anotherBtn')}
            </button>
          </div>

          {error && (
            <p role="alert" className="mt-3 px-3 py-2 text-center text-[12px] font-bold"
               style={{ border: '1px solid #C4342F', background: 'rgba(196,52,47,.12)', color: '#C4342F' }}>
              {error}
            </p>
          )}

          <button
            type="submit"
            disabled={!name.trim() || busy}
            className="font-press tap mt-4 w-full py-2.5 text-[16px] font-black
                       disabled:opacity-40"
            style={{ background: NP.ink, color: NP.paper }}
          >
            {busy ? tx('shell.save.sending') : tx('shell.save.lock')}
          </button>
          <button
            type="button"
            onClick={onCancel}
            disabled={busy}
            className="mt-2 w-full text-center text-[11.5px] underline underline-offset-2
                       disabled:opacity-40"
            style={{ color: NP.inkFaint }}
          >
            {tx('shell.save.back')}
          </button>
        </div>
      </form>
    </div>
  );
}

/* ================================================================== */

function CardScreen({
  lineup, pool, teams, rules, ready, entry,
}: {
  lineup: ReturnType<typeof useLineup>['lineup'];
  pool: PoolPlayer[];
  teams: TeamMeta[];
  rules: ReturnType<typeof resolveRules>['rules'];
  ready: boolean;
  entry: LineupEntry | undefined;
}) {
  const { t: tx, locale } = useI18n();
  const [showDemo, setShowDemo] = useState(false);
  const results = getResults(gwCode());
  const hasRealResults = results.published && Object.keys(results.performances).length > 0;

  const data: ShareCardData | null = useMemo(() => {
    if (!ready) return null;
    if (!hasRealResults && !showDemo) return null;

    const { performances, outcomes } = hasRealResults
      ? { performances: results.performances, outcomes: results.outcomes }
      : demoGameweek(lineup);

    const teamById = new Map(teams.map((t) => [t.id, t]));
    const poolById = new Map(pool.map((p) => [p.id, p]));

    /* ★ הכרטיס עובר באותו צינור כמו הטבלה — `buildLeaderboard`.
       קודם הוא קרא ל-`scoreLineup` ישירות, כלומר **בלי
       שוברי השוויון**. התוצאה: מספר על התמונה
       ששותפה ומספר אחר בטבלה, על אותו מחזור. מתוך שני מספרים
       שסותרים זה את זה, זה שהמשתמש מאמין לו הוא זה שהוא שלח
       לחברים — ואז כל הטבלה נראית שבורה. */
    const pool2 = hasRealResults && entry
      ? listEntries(gwCode(), entry.mode)
      : entry
        ? [entry]
        : [];

    const rows = pool2.length
      ? buildLeaderboard({
        entries: pool2, performances, outcomes, rules, userId: entry?.userId,
      })
      : [];

    const mine = entry ? rows.find((r) => r.entry.id === entry.id) : undefined;

    /* בלי הגשה שמורה (תצוגת הדגמה של אורח) אין שורה בטבלה —
       ואז מנקדים את ההרכב שעל המסך, בלי דירוג. */
    let score = mine?.score;
    if (!score) {
      try {
        score = scoreLineup(lineup, performances, outcomes, rules, { validate: false });
      } catch {
        return null;
      }
    }

    return {
      gameweekLabel: localizedRoundLabel(GAMEWEEK.label, GAMEWEEK.number),
      leagueLabel: pickDisplayName({ he: LEAGUE.nameHe, en: LEAGUE.nameEn }, activeLocale()),
      userName: entry?.displayName ?? tr('shell.guest'),
      totalPoints: score.totalPoints,
      rank: hasRealResults ? (mine?.rank ?? 0) : 0,
      totalPlayers: hasRealResults ? rows.length : 0,
      breakdown: {
        personal: score.personalPoints,
        result: score.resultPoints,
        captain: score.captainPoints,
        virtual: score.virtualPoints,
      },
      captainMultiplier: rules.captain.multiplier,
      url: `${SITE_URL}/`,
      urlLabel: 'DUBID.DUBELTEAM.COM',
      lineup: score.players.map((p) => ({
        name: poolById.get(p.playerId)?.nameShort ?? p.playerId,
        teamShort: teamById.get(p.teamId)?.short ?? '',
        position: p.position,
        points: p.subtotal,
        isCaptain: p.isCaptain,
      })),
    };
  }, [ready, showDemo, hasRealResults, results, lineup, pool, teams, rules, entry, locale]);

  if (data) {
    return (
      <div className="mx-auto max-w-lg px-4 pb-6">
        <ShareCard data={data} />

        {/* ═══════════ הרגע החזק ביותר בתוכנית ═══════════
            המשתמש בדיוק ראה כמה עשה. יש רגש טרי — ניצחון או
            הפסד, ושניהם עובדים — ואין לו שום משימה פתוחה. זה
            המסך היחיד שבו כרזה בגודל מלא היא המשך ולא הפרעה. */}


        {/* ★ אחרי הכרזה של אופסיידס — רצועה של המוצר השני.
            שתי יחידות באותו מסך הן בדרך כלל טעות; כאן הן
            **שני מוצרים שונים**, והמסך הזה הוא היחיד שבו
            למשתמש אין שום משימה פתוחה. */}
      </div>
    );
  }

  return (
    <div className="grid h-full place-items-center px-6 text-center">
      <div className="max-w-sm">
        <div className="mx-auto mb-4 h-1 w-16 rounded-full bg-gold" />
        <h2 className="font-press text-2xl font-black">{tx('shell.card.empty')}</h2>
        <p className="mt-2 text-sm text-chalk-dim">
          {ready
            ? tx('shell.card.auto')
            : tx('shell.card.needLineup')}
        </p>
        {ready && (
          <button
            onClick={() => setShowDemo(true)}
            className="tap mt-6 rounded-full bg-gold px-6 font-poster text-lg text-night
                       transition-transform duration-200 ease-brand active:scale-[.98]"
          >
            {tx('shell.card.demo')}
          </button>
        )}
        <p className="mt-3 text-[11px] text-chalk-dim">
          {tx('shell.card.demoNote')}
        </p>
      </div>
    </div>
  );
}

/**
 * מחולל מחזור לדוגמה. **הנתונים כאן מומצאים** ומשמשים רק לתצוגה
 * מקדימה של הכרטיס לפני שיש נתוני אמת מהאדמין. דטרמיניסטי לפי מזהה
 * השחקן, כדי שאותו הרכב ייתן תמיד את אותו כרטיס.
 */
function demoGameweek(lineup: ReturnType<typeof useLineup>['lineup']) {
  const hash = (s: string) => {
    let h = 0;
    for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0;
    return h;
  };

  const performances = new Map<string, PlayerPerformance>();
  const outcomes = new Map<string, TeamOutcome>();

  for (const slot of lineup.slots) {
    if (!slot.playerId) continue;
    const h = hash(slot.playerId);
    const goals = h % 7 === 0 ? 2 : h % 3 === 0 ? 1 : 0;
    const played = h % 11 !== 0;

    performances.set(slot.playerId, {
      playerId: slot.playerId,
      teamId: slot.teamId,
      position: slot.position,
      minutes: played ? 90 : 0,
      goals: played ? goals : 0,
      assists: played && h % 5 === 0 ? 1 : 0,
      ownGoals: 0,
      yellowCards: h % 8 === 0 ? 1 : 0,
      redCards: 0,
      saves: 0,
      penaltiesSaved: 0,
      penaltiesMissed: 0,
      goalsConceded: 0,
      cleanSheet: played && h % 4 === 0,
      played,
    });

    const tg = hash(slot.teamId);
    const result = tg % 3 === 0 ? 'W' : tg % 3 === 1 ? 'D' : 'L';
    outcomes.set(slot.teamId, {
      teamId: slot.teamId,
      result,
      goalsFor: result === 'W' ? 2 + (tg % 2) : result === 'D' ? 1 : 0,
      goalsAgainst: result === 'L' ? 1 + (tg % 2) : result === 'D' ? 1 : 0,
    });
  }

  return { performances, outcomes };
}

/* ================================================================== */

/**
 * ★ המסך הזה היה **שקר**, ובאופן שאף בדיקה לא יכלה לתפוס.
 *
 * עד עכשיו טבלת הניקוד כאן הייתה מערך קבוע שנכתב ביד. המנוע
 * מנקד לפי `RuleSet` — כולל מה שהאדמין שינה דרך
 * `game.scoring_overrides`. ברגע שהאדמין שינה ערך אחד, המערכת
 * חישבה מספר אחד והמסך הבטיח מספר אחר, לנצח, בשקט.
 *
 * זו הפרה ישירה של הדרישה ש"הניקוד יהיה ניתן להסבר למשתמשים":
 * הסבר שאינו נכון גרוע מהיעדר הסבר, כי משתמש שסופר לפיו ומקבל
 * מספר אחר מסיק שהמערכת שבורה — ולא שהמסך לא עודכן.
 *
 * עכשיו כל שורה כאן נגזרת מאותו אובייקט שהמנוע מנקד לפיו
 * (`lib/rulesExplain.ts`). אי אפשר לשנות חוק בלי שהמסך ישתנה
 * איתו, כי אין כאן מה לעדכן.
 */
export function RulesScreen({ rulesByMode }: { rulesByMode: Record<Mode, RuleSet> }) {
  const { t: tx, locale } = useI18n();
  const [tab, setTab] = useState<Mode>('full');
  const rules = rulesByMode[tab];
  const t = modeTheme(tab === 'five' ? 'five' : 'full');

  const blocks = useMemo(() => ruleBlocks(rules), [rules, locale]);
  const example = useMemo(() => exampleScore(rules), [rules]);
  const tiebreak = useMemo(() => tiebreakSteps(), [locale]);
  const [sizeA, sizeB] = splitAt(tx('shell.rules.lineupSize', { n: '{n}' }), 'n');

  return (
    /* ★ `text-chalk` על השורש ולא רק על הפריטים.
       תאי הטבלה ירשו את הצבע מהמעטפת של האפליקציה. זה עבד, אבל
       כל מסך שמרנדר את החוקים מחוץ למעטפת (תצוגה, בדיקה, עמוד
       עצמאי) קיבל טקסט כהה על רקע כהה. הצבע שייך למסך. */
    <div className="mx-auto max-w-2xl px-4 py-5 text-chalk">
      {/* ★ בורר המצב קודם לכל השאר.
          דוביד 5 ודוביד 11 חולקים את אותה טבלת ניקוד אבל **לא**
          את אותם אילוצים. מסך אחד שמתאר את שניהם היה מחייב
          לכתוב "בדוביד 11..." בכל פסקה שנייה. */}
      {/* ★ אותו בורר בדיוק כמו בדירוג: מלבן שמתמלא בצבע המצב.
          הגלולות המעוגלות שהיו כאן היו הבורר היחיד במוצר בצורה
          הזו — שני מסכים שעושים את אותה פעולה חייבים להיראות
          כאילו צייר אותם אותו עימוד. */}
      <div role="tablist" className="flex gap-2">
        {(['full', 'five'] as Mode[]).map((m) => {
          const on = tab === m;
          const mt = modeTheme(m === 'five' ? 'five' : 'full');
          return (
            <button
              key={m}
              role="tab"
              aria-selected={on}
              onClick={() => setTab(m)}
              style={on
                ? { background: mt.accent, color: NP.paper }
                : { border: `1px solid ${NP.rule}`, color: NP.inkFaint }}
              className="font-press tap flex-1 py-1.5 text-[14px] font-black transition-colors
                         duration-200 ease-brand"
            >
              {mt.name}
            </button>
          );
        })}
      </div>

      <section
        className="mt-4 rounded-2xl border p-4"
        style={{ borderColor: `${t.accent}4d`, background: `${t.accent}14` }}
      >
        <h2 className="font-press text-xl font-black" style={{ color: t.accentLight }}>
          {tx('shell.rules.oneRule')}
        </h2>
        <p className="mt-1 text-sm text-chalk-2">
          {rules.constraints.maxPlayersPerTeam === 1
            ? tx('shell.rules.onePerTeam')
            : tx('shell.rules.maxPerTeam', { n: rules.constraints.maxPlayersPerTeam })}
        </p>
        <p className="mt-1.5 text-[13px] text-chalk-dim">
          {sizeA}<span className="num">{rules.constraints.lineupSize}</span>{sizeB}
          {rules.constraints.formationAllowed.length > 0 && (
            <> · {tx('shell.rules.formations')} <span className="num">{rules.constraints.formationAllowed.join(' · ')}</span></>
          )}
          {rules.constraints.requireCaptain && <> · {tx('shell.rules.captainReq')}</>}
        </p>
      </section>

      <SectionRule>{tx('shell.rules.how')}</SectionRule>
      <p className="mt-1 text-sm text-chalk-2">{tx('shell.rules.howNote')}</p>
      {/* ★ ארבעה חלקים, אותו סדר ואותם שמות כמו בפירוט הניקוד ובכרטיס. */}
      <div className="mt-3 grid gap-3 sm:grid-cols-2">
        {blocks.map((b, i) => (
          <section key={b.key}
                   className={`rounded-2xl border border-gold/15 bg-night-2 p-4 ${b.key === 'player' || b.key === 'bonus' ? 'sm:col-span-2' : ''}`}>
            <h3 className="font-press flex items-baseline gap-2 text-lg font-black">
              <span className="num" aria-hidden="true" style={{ color: t.accentLight }}>{i + 1}</span>
              {b.title}
            </h3>
            <p className="mt-0.5 text-[13px] leading-snug text-chalk-2">{b.lead}</p>
            {b.rows.length > 0 && (
              <dl className={`mt-2 text-sm ${b.key === 'player' ? 'sm:grid sm:grid-cols-2 sm:gap-x-6' : ''}`}>
                {b.rows.map((r) => (
                  <div key={r.label} className="flex items-start justify-between gap-3 border-b border-gold/15 py-2">
                    <dt className="min-w-0">
                      {r.label}
                      {r.note && <span className="mt-0.5 block text-[12px] leading-snug text-chalk-dim">{r.note}</span>}
                    </dt>
                    <dd dir="ltr" className={`num shrink-0 font-black ${r.value.startsWith('-') ? 'text-flare' : 'text-gold'}`}>{r.value}</dd>
                  </div>
                ))}
              </dl>
            )}
          </section>
        ))}
      </div>

      <section className="mt-3 rounded-2xl border p-4" style={{ borderColor: `${t.accent}4d`, background: `${t.accent}14` }}>
        <h3 className="text-[13px] font-black">{tx('shell.rules.example')}</h3>
        <dl className="mt-1.5 text-sm">
          {example.lines.map((l) => (
            <div key={l.reason} className="flex justify-between gap-3 py-1">
              <dt>{lineText(l.reason, l.count, l.meta)}</dt>
              <dd dir="ltr" className="num font-black">{l.points > 0 ? '+' : ''}{l.points}</dd>
            </div>
          ))}
          <div className="mt-1 flex justify-between gap-3 border-t border-gold/15 pt-2 font-black">
            <dt>{tx('score.total')}</dt>
            <dd dir="ltr" className="num text-xl text-gold">{example.total}</dd>
          </div>
        </dl>
      </section>

      {/*
        ★ הרשימה זהה לסדר ההשוואה במנוע (`COMPARATORS`).
      */}
      <SectionRule>{tx('shell.rules.tie')}</SectionRule>
      <p className="mt-1 text-sm text-chalk-2">
        {tx('shell.rules.tieIntro')}
      </p>
      <ol className="mt-2 space-y-1.5 text-sm text-chalk-2">
        {tiebreak.map((label, i) => (
          <li key={label} className="flex gap-2.5">
            <span className="num shrink-0 text-chalk-dim">{i + 1}.</span>
            <span>{label}</span>
          </li>
        ))}
      </ol>

      <ShadesDivider className="my-7 px-8" />

      {/* ★ שורת טקסט ולא באנר.
          מסך החוקים הוא הרגע הקר ביותר במוצר — המשתמש קורא, הוא
          לא מחליט כלום, ואין לו רגש. באנר כאן היה מוקפץ; משפט
          שממשיך את מה שהוא כבר קורא הוא פשוט מידע נוסף. */}

      {/* ★ מסך החוקים הוא הרגע הכי קר במוצר — המשתמש קורא ולא
          מחליט כלום. לכן שורה, לא רצועה: היחידה הכי צנועה שיש,
          במקום שבו אין שום רגש לרכוב עליו. */}


      <ShadesDivider className="my-7 px-8" />

      <DubelCredit variant="card" />
    </div>
  );
}

/**
 * כותרת מדור — קו כפול מעל, קו דק מתחת.
 *
 * ★ אותה צורה בדיוק כמו בלובי ובדירוג. כותרת שהיא רק טקסט
 *   מודגש נראית כמו אפליקציה; כותרת בין שני קווים נראית כמו
 *   עמוד מודפס, וזה כל ההבדל בין שני המסכים.
 */
function SectionRule({ children }: { children: ReactNode }) {
  return (
    <div className="mt-6">
      <div aria-hidden="true"
           style={{ borderTop: `3px solid ${NP.ruleStrong}`,
                    borderBottom: `1px solid ${NP.rule}`, height: 4 }} />
      <h2 className="font-press py-1.5 text-[19px] font-black leading-none"
          style={{ color: NP.ink, textShadow: MISREGISTER }}>
        {children}
      </h2>
      <div aria-hidden="true" style={{ borderTop: `1px solid ${NP.rule}` }} />
    </div>
  );
}

/**
 * "שבת 20:00" — לכרטיס השיתוף.
 *
 * ★ אזור הזמן ננעל על ישראל, כמו בכל מקום אחר במוצר.
 *   כרטיס שנוצר בטלפון שמוגדר לאזור זמן אחר היה מודיע לחברים
 *   של המשתמש על שעת נעילה שגויה — והם היו מפספסים את המחזור.
 */
function deadlineLabel(iso: string): string {
  try {
    const d = new Date(iso);
    const tag = INTL_TAG[activeLocale()];
    const day = d.toLocaleDateString(tag, {
      weekday: 'long', timeZone: 'Asia/Jerusalem',
    }).replace(/^יום\s+/, '');
    const time = d.toLocaleTimeString(tag, {
      hour: '2-digit', minute: '2-digit', timeZone: 'Asia/Jerusalem',
    });
    return `${day} ${time}`;
  } catch {
    return '';
  }
}

/**
 * ★ המסך שמונע דריסה של טיוטה.
 *
 * שני מצבים, ושונים לגמרי במה שהם אומרים למשתמש:
 *
 *   טוען   — "רגע, מביא את מה שבנית". קצר, ולרוב לא נראה בכלל.
 *   נכשל   — "לא הצלחתי לקרוא". כאן חשוב **לא** לתת לערוך:
 *            עריכה על הרכב ריק שנראה כמו התחלה נקייה הייתה
 *            נשמרת ודורסת אחת־עשרה בחירות שנבנו במכשיר אחר.
 */
function LineupLoading({ failed }: { failed: boolean }) {
  const { t } = useI18n();
  return (
    <div
      role="status"
      className="absolute inset-0 z-10 grid place-items-center bg-night/75 backdrop-blur-[2px]"
    >
      <div className="mx-6 max-w-xs rounded-2xl border border-gold/20 bg-night-2 px-5 py-4
                      text-center edge-gold">
        {failed ? (
          <>
            <p className="text-[13.5px] font-black text-flare">{t('shell.load.failed')}</p>
            <p className="mt-1.5 text-[12px] leading-snug text-chalk-2">
              {t('shell.load.blocked')}
            </p>
            <button
              onClick={() => window.location.reload()}
              className="tap mt-3 w-full rounded-full bg-gradient-to-b from-gold-light to-gold
                         py-2 font-poster text-[13px] text-gold-ink"
            >
              {t('shell.load.retry')}
            </button>
          </>
        ) : (
          <>
            <div className="mx-auto h-1 w-12 animate-pulse rounded-full bg-gold/60" />
            <p className="mt-2.5 text-[12.5px] text-chalk-2">{t('shell.load.loading')}</p>
          </>
        )}
      </div>
    </div>
  );
}
