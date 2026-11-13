// The prize game's show rules (ported in shape from the source platform's features/games/rules.ts: first show after
// page views or seconds or exit intent, a cap per day in this browser, rest after a claim). Pure, so it is unit tested.
// The prize itself is drawn by the database; nothing here can change it.
export interface GameCfg { on: boolean; pages: number; seconds: number; exit: boolean; per_day?: number }
export interface GameMemory { day?: string; shows?: number; claimedAt?: number; closedAt?: number; won?: { label: string; at: number } }
export type GameKind = 'wheel' | 'doors';
export const GAMES: GameKind[] = ['wheel', 'doors'];
export const CLAIM_REST_DAYS = 30;
export const SAVED_DAYS = 14;
export const gameDay = (now: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
export const shownToday = (m: GameMemory, now: number) => (m.day === gameDay(now) ? m.shows ?? 0 : 0);
export const countShown = (m: GameMemory, now: number): GameMemory => ({ ...m, day: gameDay(now), shows: shownToday(m, now) + 1 });
export const savedPrize = (m: GameMemory, now: number) => (m.won && !(m.claimedAt && m.claimedAt >= m.won.at) && now - m.won.at < SAVED_DAYS * 86_400_000 ? m.won : null);
/** May a game open by itself now? */
export function mayShow(cfg: GameCfg, m: GameMemory, v: { pages: number; startedAt: number; exit?: boolean }, now: number): boolean {
  if (!cfg.on) return false;
  if (m.claimedAt && now - m.claimedAt < CLAIM_REST_DAYS * 86_400_000) return false;
  if (shownToday(m, now) >= (cfg.per_day ?? 2)) return false;
  if (m.closedAt && now - m.closedAt < 10 * 60_000) return false;
  return v.pages >= cfg.pages || now - v.startedAt >= cfg.seconds * 1000 || (cfg.exit && v.exit === true);
}
/** The game to show next: they take turns. */
export const nextGame = (shows: number): GameKind => GAMES[shows % GAMES.length]!;
/** Where the wheel stops for a prize: full turns plus the middle of the prize's slice. */
export function wheelTurn(slices: readonly string[], prize: string, turns = 5): number {
  const i = Math.max(0, slices.indexOf(prize));
  const size = 360 / Math.max(1, slices.length);
  return turns * 360 + (360 - (i * size + size / 2));
}
