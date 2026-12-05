/** True when a count that was known has gone up (the first value only sets the baseline). */
export function rose(prev: number | null, next: number): boolean {
  return prev !== null && Number.isFinite(next) && next > prev;
}
