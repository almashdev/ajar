// The prize games' rules (ported from the source platform's features/games/rules.ts): when a game may show (page
// views, seconds or exit intent, a cap per day in this browser, rest after a claim), the rotation (every game once
// before one repeats, never the same twice in a row) and the layouts the games draw. Pure, so it is unit tested.
// The prize itself is drawn by the database; nothing here can change it.
export { type PrizeWord } from '@almash/kit/games/play';
// the games' show helpers live in the kit (REQ-078); this file keeps the brand's triggers and memory
export interface GameCfg { on: boolean; pages: number; seconds: number; exit: boolean; per_day?: number }
export interface GameMemory { day?: string; shows?: number; seen?: GameKind[]; last?: GameKind; claimedAt?: number; closedAt?: number; won?: { label: string; at: number } }
export type GameKind = 'wheel' | 'doors' | 'scratch' | 'blackjack' | 'cups' | 'plinko' | 'pack' | 'coin' | 'dice' | 'slots' | 'drop' | 'mystery' | 'jar';
/** The games, in the order of the game_kinds setting: Ajar's wheel and doors, then the eleven ported ones. */
export const GAMES: GameKind[] = ['wheel', 'doors', 'scratch', 'blackjack', 'cups', 'plinko', 'pack', 'coin', 'dice', 'slots', 'drop', 'mystery', 'jar'];
export const CLAIM_REST_DAYS = 30;
export const SAVED_DAYS = 14;
export const gameDay = (now: number) => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date(now));
/** Today's date in Toronto, the clock every rental day uses. */
export const todayToronto = () => gameDay(Date.now());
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
/** The games this browser has shown in the current round, with one more: once every game on was shown, a new round
 *  starts with the one just shown (so the next is never the same twice in a row). */
export function addSeen(seen: GameKind[] | undefined, g: GameKind, on: GameKind[] = GAMES): GameKind[] {
  const s = (seen ?? []).filter((x) => on.includes(x));
  const next = s.includes(g) ? s : [...s, g];
  return on.every((x) => next.includes(x)) ? [g] : next;
}
/** The games that may come next: the ones still to come in this round (all of them again once the round is
 *  complete), never the game shown last while another is on. */
export function unseen(seen: GameKind[] | undefined, on: GameKind[] = GAMES, last?: GameKind): GameKind[] {
  const s = (seen ?? []).filter((x) => on.includes(x));
  let left = on.filter((x) => !s.includes(x));
  if (!left.length) left = on;
  const fresh = left.filter((x) => x !== last);
  return fresh.length ? fresh : left;
}
/** One pick by weight among the games that may come next (weights: the game_kinds setting; 0 turns a game off). */
export function nextGame(a: { seen?: GameKind[]; last?: GameKind; weights?: Partial<Record<GameKind, number>>; r: () => number }): GameKind | null {
  const on = GAMES.filter((g) => (a.weights ? (a.weights[g] ?? 0) > 0 : true));
  if (!on.length) return null;
  const pool = unseen(a.seen, on, a.last);
  const w = pool.map((g) => (a.weights ? a.weights[g] ?? 0 : 1));
  const total = w.reduce((x, y) => x + y, 0);
  let x = a.r() * total;
  for (let i = 0; i < pool.length; i++) { x -= w[i]!; if (x < 0) return pool[i]!; }
  return pool[pool.length - 1]!;
}

