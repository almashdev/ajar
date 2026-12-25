// The lister's real answer time and acceptance rate, in words. Pure. Nothing shows until there are enough real answers.
export const answerTime = (m: number | null | undefined): string | null => (m == null ? null : m <= 60 ? 'within an hour' : m <= 360 ? 'within a few hours' : m <= 1440 ? 'within a day' : m <= 4320 ? 'within a few days' : null);
export function answerWords(x: { response_minutes?: number | null; accept_percent?: number | null }): string[] {
  const t = answerTime(x.response_minutes);
  return [...(t ? [`Usually answers ${t}`] : []), ...(x.accept_percent != null ? [`Accepts ${x.accept_percent}% of requests`] : [])];
}
