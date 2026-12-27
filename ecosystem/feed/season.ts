// ecosystem/feed — byte-identical in every repo of the universe; owned by the contract; no provider field name outside its adapter file
/**
 * ecosystem/feed/season.ts — what a player did this season, in one competition (365scores).
 *
 * One request carries 20 players. The answer is large (about 40KB a player), so it is reduced here
 * to one short row per player and never stored raw.
 */
export interface SeasonRow {
  athlete: string;
  /** matches played in / matches his team had to play */
  apps: number;
  teamGames: number;
  minutes: number | null;
  goals: number;
  assists: number;
  yellow: number;
  red: number;
  cleanSheets: number | null;
  rating: number | null;
}

export const SEASON_BATCH = 20;

const first = (raw: unknown): number | null => {
  const m = String(raw ?? '').match(/\d+(?:\.\d+)?/);
  return m ? Number(m[0]) : null;
};

/** null = the provider has no season line for him here. That is "unknown", never "zero". */
export function mapSeason(athlete: any, competitionId: number): SeasonRow | null {
  const block = (athlete?.highlightStats ?? []).find((h: any) => Number(h?.competitionId) === competitionId);
  const stats = new Map<string, unknown>((block?.stats ?? []).map((s: any) => [String(s?.name ?? ''), s?.value]));
  const share = String(stats.get('Appearances') ?? '').match(/^(\d+)\s*\/\s*(\d+)$/);
  if (!athlete?.id || !share || Number(share[2]) === 0) return null;
  return {
    athlete: String(athlete.id),
    apps: Number(share[1]),
    teamGames: Number(share[2]),
    minutes: first(stats.get('Minutes Played')),
    goals: first(stats.get('Goals')) ?? 0,
    assists: first(stats.get('Assists')) ?? 0,
    yellow: first(stats.get('Yellow Cards')) ?? 0,
    red: first(stats.get('Red Cards')) ?? 0,
    cleanSheets: first(stats.get('Clean Sheets')),
    rating: first(stats.get('Rating')),
  };
}

export async function fetchSeason(http: (url: string) => Promise<any>, athleteIds: string[], competitionId: number): Promise<SeasonRow[]> {
  const out: SeasonRow[] = [];
  for (let i = 0; i < athleteIds.length; i += SEASON_BATCH) {
    const ids = athleteIds.slice(i, i + SEASON_BATCH).join(',');
    const j: any = await http(`https://webws.365scores.com/web/athletes/?appTypeId=5&langId=1&fullDetails=true&athletes=${ids}`);
    for (const a of j?.athletes ?? []) {
      const row = mapSeason(a, competitionId);
      if (row) out.push(row);
    }
  }
  return out;
}
