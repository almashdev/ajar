// The prize games' rules (ported from the source platform's features/games/rules.ts): when a game may show (page
// views, seconds or exit intent, a cap per day in this browser, rest after a claim), the rotation (every game once
// before one repeats, never the same twice in a row) and the layouts the games draw. Pure, so it is unit tested.
// The prize itself is drawn by the database; nothing here can change it.
export interface GameCfg { on: boolean; pages: number; seconds: number; exit: boolean; per_day?: number }
export interface GameMemory { day?: string; shows?: number; seen?: GameKind[]; last?: GameKind; claimedAt?: number; closedAt?: number; won?: { label: string; at: number } }
export type GameKind = 'wheel' | 'doors' | 'scratch' | 'blackjack' | 'cups' | 'plinko' | 'pack' | 'coin' | 'dice' | 'slots' | 'drop' | 'mystery';
/** The games, in the order of the game_kinds setting: Ajar's wheel and doors, then the ten ported ones. */
export const GAMES: GameKind[] = ['wheel', 'doors', 'scratch', 'blackjack', 'cups', 'plinko', 'pack', 'coin', 'dice', 'slots', 'drop', 'mystery'];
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

/** A prize's words; replay: "another go", a second game. */
export interface PrizeWord { key: string; short: string; label: string; replay?: boolean; rare?: boolean }

/** The wheel's 12 slices: the most common prize on every other slice, the rest in turn between them (the rarest once
 *  or twice), so the wheel looks lively; the terms say the chances differ. Every prize is on the wheel: with more
 *  prizes than the slices between, some of the common prize's slices give way to them. */
export function wheelSlices(prizes: PrizeWord[], n = 12): PrizeWord[] {
  if (!prizes.length) return [];
  if (prizes.length === 1) return Array.from({ length: n }, () => prizes[0]!);
  const [top, ...rest] = prizes;
  // rest in the order of the table (most to least likely); the rarer ones appear less often
  const cycle: PrizeWord[] = [];
  rest.forEach((p, i) => { for (let k = 0; k < Math.max(1, rest.length - i); k++) cycle.push(p); });
  const spread: PrizeWord[] = [];
  const pool = [...cycle];
  // interleave so equal prizes are apart
  while (pool.length) { for (const p of rest) { const j = pool.indexOf(p); if (j >= 0) { spread.push(p); pool.splice(j, 1); } } }
  const out = Array.from({ length: n }, (_, i) => (i % 2 === 0 ? top! : spread[((i - 1) / 2) % spread.length]!));
  // a prize that found no slice takes one of the common prize's, from the far side
  const missing = rest.filter((p) => !out.includes(p));
  missing.forEach((p, k) => { out[n - 2 - 2 * k] = p; });
  return out;
}

/** Where the wheel stops: total degrees to turn so the pointer (at the top) rests inside a slice showing the prize.
 *  near: stop close to the edge next to another prize, for a near miss. */
export function wheelStop(slices: PrizeWord[], key: string, r: () => number, turns = 5, near = true): { index: number; degrees: number } {
  const matches = slices.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
  const index = matches.length ? matches[Math.floor(r() * matches.length)]! : 0;
  const size = 360 / slices.length;
  // inside the slice: 15% to 85% of its width, or 8% to 18% from an edge for a near miss
  const within = near ? (r() < 0.5 ? 0.08 + r() * 0.1 : 0.82 + r() * 0.1) : 0.15 + r() * 0.7;
  const at = index * size + within * size; // the angle of the slice point that must come to the top
  return { index, degrees: turns * 360 + (360 - at) };
}

/** Plinko's slots (rows + 1): the rarest prize in the middle, then the next rarest beside it, left and right in turn,
 *  the most common at the sides. Every prize has a slot while there are slots enough. */
export function plinkoSlots(prizes: PrizeWord[], rows = 8): PrizeWord[] {
  const n = rows + 1;
  if (!prizes.length) return [];
  const rarest = [...prizes].reverse(); // least likely first
  const mid = Math.floor(n / 2);
  const out: PrizeWord[] = Array.from({ length: n }, () => prizes[0]!);
  // the order outwards from the middle: mid, mid-1, mid+1, mid-2, mid+2, ...
  const order = [mid];
  for (let d = 1; order.length < n; d++) { if (mid - d >= 0) order.push(mid - d); if (mid + d < n) order.push(mid + d); }
  rarest.slice(0, n).forEach((p, i) => { out[order[i]!] = p; });
  return out;
}

/** A path down the pegs (true: right) that ends in a slot showing the prize. It stays near the middle as long as it
 *  can and turns off late, so the disc passes the big prizes (a near miss) and still lands where the draw says. */
export function plinkoPath(slots: PrizeWord[], key: string, r: () => number): { slot: number; moves: boolean[] } {
  const rows = slots.length - 1;
  const matches = slots.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
  const slot = matches.length ? matches[Math.floor(r() * matches.length)]! : Math.floor(rows / 2);
  let right = slot, left = rows - slot;
  const moves: boolean[] = [];
  for (let i = 0; i < rows; i++) {
    const remaining = rows - i;
    let go: boolean;
    if (right === remaining) go = true; // only rights left to reach the slot
    else if (left === remaining) go = false;
    else {
      const pos = moves.filter(Boolean).length - i / 2; // left of the middle when negative
      go = pos < 0 ? true : pos > 0 ? false : r() < 0.5;
    }
    moves.push(go);
    if (go) right--; else left--;
  }
  return { slot, moves };
}

/** Blackjack: the value of a hand (aces 1 or 11). */
export function handValue(cards: number[]): number {
  let total = 0, aces = 0;
  for (const c of cards) { if (c === 1) { aces++; total += 11; } else total += Math.min(c, 10); }
  while (total > 21 && aces) { total -= 10; aces--; }
  return total;
}

/** A shuffled deck of ranks 1 (ace) to 13 (king), four of each. */
export function deck(r: () => number): number[] {
  const d = Array.from({ length: 52 }, (_, i) => (i % 13) + 1);
  for (let i = d.length - 1; i > 0; i--) { const j = Math.floor(r() * (i + 1)); [d[i], d[j]] = [d[j]!, d[i]!]; }
  return d;
}

export type HandResult = 'blackjack' | 'win' | 'push' | 'lose' | 'bust';
/** The dealer draws to 17; the result of the hand (the prize is the same whatever happens). */
export function settle(player: number[], dealer: number[], draw: () => number): { dealer: number[]; result: HandResult } {
  const p = handValue(player);
  const d = [...dealer];
  if (p > 21) return { dealer: d, result: 'bust' };
  if (p === 21 && player.length === 2) return { dealer: d, result: 'blackjack' };
  while (handValue(d) < 17) d.push(draw());
  const dv = handValue(d);
  return { dealer: d, result: dv > 21 || p > dv ? 'win' : p === dv ? 'push' : 'lose' };
}

/** The cups' shuffle: a list of swaps (pairs of positions) for about three seconds of motion. */
export function cupSwaps(r: () => number, count = 7): Array<[number, number]> {
  const pairs: Array<[number, number]> = [[0, 1], [1, 2], [0, 2]];
  const out: Array<[number, number]> = [];
  for (let i = 0; i < count; i++) {
    let p = pairs[Math.floor(r() * 3)]!;
    if (out.length && out[out.length - 1]![0] === p[0] && out[out.length - 1]![1] === p[1]) p = pairs[(pairs.indexOf(p) + 1) % 3]!;
    out.push(p);
  }
  return out;
}
/** a prize's words on a small surface (a wheel slice, a reel, a Plinko slot): the font scale for its short word,
 *  1 up to four letters ("$100", "FREE"), smaller for a longer one ("REPLAY"). */
export const shortScale = (short: string) => (short.length <= 4 ? 1 : 4 / short.length);

/** The card pack: five cards, four Ajar picture cards (never a real trading card design) and the prize last. */
export type PackCard = { kind: 'art'; title: string; hue: number } | { kind: 'prize' };
const ART = ['Weekend project', 'Camping trip', 'Backyard party', 'Moving day', 'Studio day', 'Garden day', 'Game night', 'Beach day'];
export function packCards(r: () => number, count = 5): PackCard[] {
  const pool = [...ART];
  const art: PackCard[] = [];
  for (let i = 0; i < count - 1; i++) {
    const j = Math.floor(r() * pool.length);
    art.push({ kind: 'art', title: pool.splice(j, 1)[0]!, hue: Math.floor(r() * 360) });
  }
  return [...art, { kind: 'prize' }];
}
/** How far the top strip is torn (0 to 1) after a drag from x0 to x across a pack w wide; open at 0.6. */
export const tearProgress = (x0: number, x: number, w: number) => (w <= 0 ? 0 : Math.max(0, Math.min(1, Math.abs(x - x0) / w)));
export const TORN = 0.6;

/** The slot machine: three reels of the prize table's words (each prize at least once, the common ones more
 *  often, the rare ones once), and where each reel stops so the middle row shows the drawn prize three times. The
 *  first two reels often pass a bigger prize just before they stop. */
export function slotStrip(prizes: PrizeWord[], n = 12): PrizeWord[] { return wheelSlices(prizes, n); }
export function slotStops(strip: PrizeWord[], key: string, r: () => number, reels = 3): number[] {
  const at = strip.map((s, i) => (s.key === key ? i : -1)).filter((i) => i >= 0);
  const pick = () => (at.length ? at[Math.floor(r() * at.length)]! : 0);
  return Array.from({ length: reels }, pick);
}
/** A die's face (1 to 6). The dice and the coin are for show: whatever they land on, the prize is the one drawn. */
export const dieFace = (r: () => number) => 1 + Math.min(5, Math.floor(r() * 6));
export type CoinSide = 'heads' | 'tails';
export const coinFlip = (r: () => number): CoinSide => (r() < 0.5 ? 'heads' : 'tails');
/** The mystery boxes: three closed boxes; whichever is picked opens on the drawn prize, the other two stay shut. */
export const MYSTERY_BOXES = 3;
