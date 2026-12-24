// How renting works, on the home page: four moments drawn in the same line as the category icons.
const STEPS: Array<[string, string, React.ReactNode]> = [
  ['Find it nearby', 'Every listing shows the price per day and the pickup area.', <><circle key="a" cx="21" cy="21" r="12" fill="var(--amber-soft)" /><path key="b" d="M30 30l11 11M21 15v6l4 3" /></>],
  ['Ask for your days', 'Pick your days and say what it is for. Sending a request is free.', <><rect key="a" x="7" y="10" width="34" height="31" rx="4" fill="var(--card)" /><path key="b" d="M7 19h34M16 6v8M32 6v8" /><path key="c" d="M15 27h18v7H15z" fill="var(--amber)" /></>],
  ['The lister says yes', 'You sign the terms and pay on Ajar. Phone numbers and emails stay private.', <><path key="a" d="M8 9h32a3 3 0 0 1 3 3v19a3 3 0 0 1-3 3H22l-9 8v-8H8a3 3 0 0 1-3-3V12a3 3 0 0 1 3-3z" fill="var(--card)" /><path key="b" d="M16 21l6 6 11-11" stroke="var(--jade)" strokeWidth="3.6" /></>],
  ['Pick up, use, return', 'You both check it over at pickup and again when it comes back.', <><path key="a" d="M12 42V8h18v34z" fill="var(--amber-soft)" /><path key="b" d="M30 8l10 5v33l-10-4z" fill="var(--jade)" /><path key="c" d="M34 27v3M6 42h24" /></>]
];
export function HowSteps() {
  return (
    <ol className="how">{STEPS.map(([h, p, art], i) => <li key={h}>
      <svg viewBox="0 0 48 48" width="56" height="56" fill="none" stroke="var(--ink)" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">{art}</svg>
      <span><b><span className="how-n">{i + 1}</span>{h}</b>{p}</span></li>)}</ol>
  );
}
