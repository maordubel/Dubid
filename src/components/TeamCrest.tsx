/**
 * components/TeamCrest.tsx — סמל קבוצה, עם נפילה חיננית לחולצה.
 *
 * קומפוננט אחד לכל מקום שבו מוצגת קבוצה: בחירת שחקן, בורר קבוצות,
 * מגרש, לוח משחקים, כרטיסים, דירוג. כך אין שני מקומות שמחליטים
 * מה קורה כשסמל חסר.
 */
import { useState } from 'react';
import { teamLogo } from '../data/teamLogos.ts';
import { teamColor } from '../data/teamColors.ts';
import { Jersey } from './Jersey.tsx';

/**
 * שני תווים לריבוע הזעיר.
 *
 * ★ למה זה לא `slice(0, 2)`
 *
 * בפורמט הקודם (`ה.תא`, `מ.נתניה`) חיתוך נאיבי החזיר `ה.` ו-`מ.`
 * — כלומר **כל קבוצות הפועל נראו זהות**, וכך גם כל מכבי. זה
 * בדיוק ההפך ממה שסמל אמור לעשות.
 *
 * בפורמט הנוכחי יש שתי צורות, ולכל אחת כלל משלה:
 *
 *   `מ·ת״א`  → אות המועדון + האות הראשונה של העיר  → `מת`
 *   `נתניה`  → שתי האותיות הראשונות                → `נת`
 *
 * גרשיים וגרש נופלים תמיד — הם סימני קיצור ולא אותיות, ובריבוע
 * של 20 פיקסלים הם רק רעש.
 */
function microShort(short?: string): string {
  const clean = (short ?? '').replace(/[״׳"'\-]/g, '');
  const dot = clean.search(/[·.]/);
  if (dot > 0 && dot + 1 < clean.length) return clean[0] + clean[dot + 1];
  return clean.slice(0, 2);
}

export function TeamCrest({
  teamId, short, size = 32, className = '',
}: {
  teamId: string;
  /** קיצור לתצוגה כשאין סמל וגם החולצה קטנה מדי. */
  short?: string;
  /** פיקסלים, או `'fluid'` כדי למלא את רוחב ההורה. */
  size?: number | 'fluid';
  className?: string;
}) {
  const src = teamLogo(teamId);
  const fluid = size === 'fluid';
  const px = fluid ? 40 : (size as number);
  // ★ גם כשיש סמל הוא יכול להיכשל בטעינה (רשת, קובץ חסר).
  //   הדגל הזה הופך את הכישלון לנפילה מסודרת ולא לריבוע שבור.
  const [failed, setFailed] = useState(false);

  if (src && !failed) {
    return (
      <img
        src={src}
        alt=""
        loading="lazy"
        decoding="async"
        onError={() => setFailed(true)}
        className={`object-contain ${fluid ? 'aspect-square w-full' : ''} ${className}`}
        /* קו אור דק: סמל כחול-כהה (טוטנהאם, מכבי ת״א) נעלם על רקע לילה */
        style={{ ...(fluid ? {} : { width: px, height: px }), filter: 'drop-shadow(0 0 .6px rgba(255,255,255,.85)) drop-shadow(0 0 3px rgba(255,255,255,.3))' }}
      />
    );
  }

  // אין סמל — חולצה בצבעי המועדון. זהות תקינה, ובטוחה משפטית.
  if (fluid || px >= 26) {
    return (
      <span
        className={`inline-grid place-items-center ${fluid ? 'w-full' : ''} ${className}`}
        style={fluid ? undefined : { width: px, height: px }}
      >
        <Jersey teamId={teamId} size={fluid ? 'fluid' : px} />
      </span>
    );
  }

  // קטן מדי גם לחולצה — ריבוע בצבע המועדון עם הקיצור.
  const kit = teamColor(teamId);
  return (
    <span
      className={`inline-grid place-items-center rounded font-black ${className}`}
      style={{
        width: px, height: px,
        background: kit.primary, color: kit.ink,
        fontSize: Math.max(8, px * 0.38),
      }}
    >
      {microShort(short)}
    </span>
  );
}
