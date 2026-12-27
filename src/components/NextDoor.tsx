/**
 * components/NextDoor.tsx — הבית הגדול, בשפה של העיתון.
 *
 *  · NextDoorClip — גזיר אחד: משחק מהמחזור שיש לו עכשיו זירה פתוחה ב-OFFSIDES.
 *  · DoorProse    — משפט בעיתון עם קישורים בתוך הטקסט: המשחק, וסיפורי המועדונים ב-FAN LIFE.
 *  · HouseLine    — שלוש הדלתות של הבית, ומה פתוח בכל אחת.
 *
 * כל קישור עובר ב-`trackedClick` (handoff עם הרגע שלו), וכל הבטחה באה מ-`shared.doors`.
 * אין דלת פתוחה = אין גזיר. אף אחד מהם לא מרחף ולא מכסה משחק.
 */
import { Fragment, useMemo, useState, type ReactNode } from 'react';
import { APP_URL, clubPath, matchPath, type DoorMatch, type Doors } from '../../ecosystem/sdk.ts';
import { trackedClick } from '../lib/ecosystem.ts';
import { pickDoorMatch, useDoors } from '../lib/doors.ts';
import { NIGHT_PRESS as NP } from '../lib/pressPalette.ts';
import { countdownShort } from '../lib/roundContext.ts';
import { kickoffDateLabel, kickoffTimeLabel } from '../data/fixtures.ts';
import { TEAM_BY_ID } from '../data/squads.ts';
import { displayName } from '../lib/i18n/names.ts';
import { useI18n } from '../lib/i18n/index.tsx';
import { TeamCrest } from './TeamCrest.tsx';

const matchHref = (m: DoorMatch) => APP_URL.offsides + matchPath(m);

function useTeamName() {
  const { locale } = useI18n();
  return (id: string | null, fallback: string) => {
    const tm = id ? TEAM_BY_ID.get(id) : undefined;
    return tm ? displayName({ he: tm.nameHe, en: tm.nameEn, el: tm.nameEl }, locale) || fallback : fallback;
  };
}

/** קישור בתוך משפט. */
function Ink({ href, campaign, children }: { href: string; campaign: string; children: ReactNode }) {
  return (
    <a href={href} target="_blank" rel="noopener noreferrer" className="door-ink"
       onClick={(e) => trackedClick(e, href, campaign)}>{children}</a>
  );
}

/** מחליף {מפתח} במשפט מתורגם ברכיב, כדי שסדר המילים יישאר של השפה. */
export function weave(text: string, parts: Record<string, ReactNode>): ReactNode[] {
  return text.split(/(\{\w+\})/).filter(Boolean).map((s, i) => {
    const k = /^\{(\w+)\}$/.exec(s)?.[1];
    return <Fragment key={i}>{k && k in parts ? parts[k] : s}</Fragment>;
  });
}

const DISMISS = 'ui.nextdoor.off';
const dismissed = (id: string) => { try { return sessionStorage.getItem(DISMISS) === id; } catch { return false; } };

export function NextDoorClip({ nowMs, fixtureIds, myTeams, place, className = '' }: {
  nowMs: number; fixtureIds: readonly string[]; myTeams?: readonly string[]; place: 'lobby' | 'locked'; className?: string;
}) {
  const { t } = useI18n();
  const name = useTeamName();
  const doors = useDoors(nowMs);
  const [, again] = useState(0);
  const ids = new Set(fixtureIds);
  const mine = useMemo(() => new Set(myTeams ?? []), [myTeams]);
  const m = doors ? pickDoorMatch(doors.matches, ids, mine, TEAM_BY_ID) : null;
  if (!m || dismissed(m.id)) return null;
  const home = name(m.homeTeam, m.home), away = name(m.awayTeam, m.away);
  const left = countdownShort(Date.parse(m.until) - nowMs);
  const isMine = (m.homeTeam && mine.has(m.homeTeam)) || (m.awayTeam && mine.has(m.awayTeam));
  return (
    <aside className={`door-clip ${className}`} aria-label={t('door.aria')} data-door={place}>
      <a href={matchHref(m)} target="_blank" rel="noopener noreferrer" className="door-clip-link"
         onClick={(e) => trackedClick(e, matchHref(m), `clip-${place}`)}>
        <span className="flex shrink-0 items-center" aria-hidden="true">
          {m.homeTeam && <TeamCrest teamId={m.homeTeam} size={34} />}
          {m.awayTeam && <span className="-ms-2"><TeamCrest teamId={m.awayTeam} size={34} /></span>}
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[10.5px] font-black" style={{ color: NP.redLight }}>
            {t(isMine ? 'door.kickerMine' : 'door.kicker')}{left ? <> · <bdi>{left}</bdi></> : null}
          </span>
          <span className="block font-press text-[15.5px] font-black leading-tight" style={{ color: NP.ink }}>
            <bdi>{home}</bdi> – <bdi>{away}</bdi>
          </span>
          <span className="block text-[11.5px] leading-snug" style={{ color: NP.inkDim }}>{t('door.body')}</span>
        </span>
        <img src="/brand/offsides@160.png" alt="OFFSIDES" width={46} height={45} className="shrink-0" decoding="async" />
      </a>
      <button type="button" className="door-clip-x" aria-label={t('door.close')}
              onClick={() => { try { sessionStorage.setItem(DISMISS, m.id); } catch { /* נסגר עד הרענון */ } again((n) => n + 1); }}>×</button>
    </aside>
  );
}

/** שורות עיתון: המשחק הקרוב עם זירה, והמועדונים במחזור הזה שיש להם סיפור ב-FAN LIFE. */
export function DoorProse({ nowMs, fixtures, className = '' }: {
  nowMs: number; fixtures: readonly { id: string; homeTeamId: string; awayTeamId: string }[]; className?: string;
}) {
  const { t, locale } = useI18n();
  const name = useTeamName();
  const doors = useDoors(nowMs);
  if (!doors) return null;
  const ids = new Set(fixtures.map((f) => f.id));
  // הגזיר שמעל כבר מציג את הראשון: המשפט ממשיך למשחק הבא, ולא חוזר עליו
  const first = pickDoorMatch(doors.matches, ids, undefined, TEAM_BY_ID);
  const m = pickDoorMatch(doors.matches.filter((x) => x.id !== first?.id), ids, undefined, TEAM_BY_ID);
  const teams = new Set(fixtures.flatMap((f) => [f.homeTeamId, f.awayTeamId]));
  const clubs = doors.clubs.filter((c) => teams.has(c.team)).slice(0, 4);
  if (!m && clubs.length === 0) return null;
  const list = clubs.map((c, i) => (
    <Fragment key={c.club}>
      {i > 0 ? (i === clubs.length - 1 ? ` ${t('door.and')}` : ', ') : null}
      <Ink href={APP_URL.fanlife + clubPath(c.club, locale)} campaign="prose-club"><bdi>{name(c.team, c.nameEn ?? '')}</bdi></Ink>
    </Fragment>
  ));
  return (
    <section className={`door-prose ${className}`} aria-label={t('door.aria')}>
      <h3 className="font-press text-[15px] font-black" style={{ color: NP.gold }}>{t('door.title')}</h3>
      <p>
        {m && weave(t('door.proseMatch'), {
          match: <Ink href={matchHref(m)} campaign="prose-match"><bdi>{name(m.homeTeam, m.home)}</bdi> – <bdi>{name(m.awayTeam, m.away)}</bdi></Ink>,
          when: <span>{kickoffDateLabel(m.until)} {kickoffTimeLabel(m.until, true)}</span>,
        })}
        {m && clubs.length > 0 ? ' ' : null}
        {clubs.length > 0 && weave(t('door.proseClubs'), { clubs: list })}
      </p>
    </section>
  );
}

/** שלוש דלתות, בית אחד. DUBID מסומן כמקום שבו עומדים. */
export function HouseLine({ nowMs }: { nowMs: number }) {
  const { t, locale } = useI18n();
  const doors: Doors | null = useDoors(nowMs);
  const fl = `${APP_URL.fanlife}/?lang=${locale}`;
  const n = doors?.matches.length ?? 0;
  return (
    <nav className="house-line" aria-label={t('door.house')}>
      <a href={fl} target="_blank" rel="noopener noreferrer" onClick={(e) => trackedClick(e, fl, 'house')}>
        <img src="/brand/fanlife@96.webp" alt="" width={34} height={34} loading="lazy" />
        <b>FAN LIFE</b><span>{t('door.fanlife')}</span>
      </a>
      <span aria-current="page">
        <img src="/brand/dubid-mark-gold.png" alt="" width={34} height={34} loading="lazy" />
        <b>DUBID</b><span>{t('door.here')}</span>
      </span>
      <a href={APP_URL.offsides} target="_blank" rel="noopener noreferrer" onClick={(e) => trackedClick(e, APP_URL.offsides, 'house')}>
        <img src="/brand/offsides@160.png" alt="" width={34} height={34} loading="lazy" />
        <b>OFFSIDES</b><span>{n > 0 ? t(n === 1 ? 'door.offsidesOne' : 'door.offsidesN', { n }) : t('door.offsides')}</span>
      </a>
    </nav>
  );
}
