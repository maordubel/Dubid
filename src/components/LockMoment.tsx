/**
 * components/LockMoment.tsx — הרגע שבו ההרכב ננעל.
 *
 * שער של עיתון: שורות ההרכב עולות מהשוער לחלוץ, ואז חותמת "ננעל" יורדת על הדף.
 * שתי שניות בערך, ואז כרטיס השיתוף. לחיצה בכל מקום מדלגת. רק אחרי אישור שרת.
 */
import { useEffect, useRef, type CSSProperties } from 'react';
import { useI18n } from '../lib/i18n/index.tsx';
import { PRESS } from '../lib/pressPalette.ts';
import { modeTheme } from '../lib/modeTheme.ts';
import type { RevealCardData } from '../lib/revealCard.ts';
import { reducedMotion } from '../lib/reducedMotion.ts';
import { Footballer } from './Footballer.tsx';

const ROW_MS = 210;
const ORDER = ['GK', 'DEF', 'MID', 'FWD'] as const;

export function LockMoment({ data, onDone }: { data: RevealCardData; onDone: () => void }) {
  const { t } = useI18n();
  const rows = ORDER.map((pos) => data.lineup.filter((p) => p.position === pos)).filter((r) => r.length > 0);
  const sealAt = 260 + rows.length * ROW_MS + 160;
  const done = useRef(onDone);
  done.current = onDone;

  useEffect(() => {
    const calm = reducedMotion();
    const thud = window.setTimeout(() => navigator.vibrate?.([22, 40, 60]), calm ? 0 : sealAt + 200);
    const end = window.setTimeout(() => done.current(), calm ? 1100 : sealAt + 1150);
    return () => { clearTimeout(thud); clearTimeout(end); };
  }, [sealAt]);

  return (
    <button type="button" onClick={onDone} aria-label={t('lineup.lock.skip')}
            className="fixed inset-0 z-[60] grid w-full place-items-center overflow-hidden bg-night/95 px-6">
      <span className="lock-page block w-full max-w-[340px]">
        <span className="lock-thud relative block px-4 pb-8 pt-3 text-center shadow-2xl"
              style={{ '--d': `${sealAt + 200}ms`, background: PRESS.paper, color: PRESS.ink } as CSSProperties}>
          <span className="block border-b-2 pb-1.5 text-[12px] font-black" style={{ borderColor: PRESS.ink }}>
            <bdi>{data.leagueLabel}</bdi> · <bdi>{data.gameweekLabel}</bdi>
          </span>
          <span className="mt-2 block truncate font-press text-[26px] font-black leading-tight"><bdi>{data.userName}</bdi></span>
          <span className="mt-2 grid gap-2.5 rounded-[3px] px-1 py-3" style={{ background: '#2E6B41', boxShadow: `inset 0 0 0 3px ${modeTheme(data.mode).accent}` }}>
            {rows.map((row, r) => (
              <span key={r} className="lock-row flex justify-center gap-1.5" style={{ '--d': `${260 + r * ROW_MS}ms` } as CSSProperties}>
                {row.map((p) => (
                  <span key={`${p.teamId}-${p.name}`} className="flex w-[58px] flex-col items-center">
                    <span className="block w-9"><Footballer teamId={p.teamId} position={p.position} captain={p.isCaptain} /></span>
                    <bdi className="w-full truncate rounded-[2px] px-0.5 text-[10.5px] font-black leading-[1.35]"
                         style={{ background: p.isCaptain ? PRESS.red : PRESS.paper, color: p.isCaptain ? '#fff' : PRESS.ink }}>{p.name}</bdi>
                  </span>
                ))}
              </span>
            ))}
          </span>
          <span className="pointer-events-none absolute inset-x-0 -bottom-9 grid place-items-center">
            <span className="lock-seal block rounded-[4px] border-[5px] px-5 py-1 font-press text-[40px] font-black leading-[1.15]"
                  style={{ '--d': `${sealAt}ms`, borderColor: PRESS.red, color: PRESS.red, background: 'rgba(255,255,255,.93)' } as CSSProperties}>
              {t('lineup.lock.sealed')}
            </span>
          </span>
        </span>
      </span>
    </button>
  );
}
