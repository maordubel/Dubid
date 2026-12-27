/**
 * components/NextRoundCard.tsx — מה עושים כשהמחזור נעול.
 *
 * מסך נעול בלי "מתי חוזרים" הוא מבוי סתום. הכרטיס אומר מתי המחזור הבא נפתח
 * (שני 09:00 שעון אתונה, כמו ב-`game.auto_advance`), מתי הוא נועל ומי משחק בו.
 */
import { NIGHT_PRESS as NP } from '../lib/pressPalette.ts';
import { countdownShort, deadlineLabel } from '../lib/roundContext.ts';
import { openingOf } from '../lib/roundOpening.ts';
import { useI18n } from '../lib/i18n/index.tsx';
import { useNextRound } from './RoundBar.tsx';
import { TeamCrest } from './TeamCrest.tsx';

export function NextRoundCard({ code, nowMs }: { code: string; nowMs: number }) {
  const { t } = useI18n();
  const st = useNextRound(code, true);
  const next = st.status === 'ready' ? st.data : st.status === 'error' ? st.cached ?? null : null;
  if (!next) return null;
  const opens = next.lockAt ? openingOf(next.lockAt) : null;
  const left = opens !== null ? countdownShort(opens - nowMs) : null;

  return (
    <section className="relative z-[2] mx-3 mt-2 px-3 py-3"
             style={{ border: `1px solid ${NP.gold}`, background: NP.card }}
             aria-label={t('round.nextTab', { n: next.number })}>
      <div className="flex items-baseline justify-between gap-3">
        <h3 className="font-press text-[17px] font-black" style={{ color: NP.ink }}>
          {t('round.nextTab', { n: next.number })}
        </h3>
        {left && opens !== null && (
          <span className="text-[12.5px] font-black" style={{ color: NP.goldLight }}>
            {t('round.opensIn', { t: left })}
          </span>
        )}
      </div>
      <p className="mt-0.5 text-[12.5px] leading-snug" style={{ color: NP.inkDim }}>
        {opens !== null && left ? <>{t('round.opensAt', { when: deadlineLabel(new Date(opens).toISOString()) })} · </> : null}
        {next.lockAt ? t('round.nextLocks', { when: deadlineLabel(next.lockAt) }) : t('round.fixturesTba')}
      </p>
      {next.fixtures.length > 0 && (
        <ul className="mt-2.5 flex flex-wrap gap-x-3 gap-y-2" aria-hidden="true">
          {next.fixtures.slice(0, 10).map((f) => (
            <li key={f.id} className="flex items-center gap-1">
              <TeamCrest teamId={f.homeTeamId} size={26} />
              <span className="text-[10px]" style={{ color: NP.inkFaint }}>–</span>
              <TeamCrest teamId={f.awayTeamId} size={26} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
