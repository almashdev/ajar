// The device of a sign-in in a few plain words, from the browser's own line: "Chrome on Windows". Pure.
export function deviceWords(ua: string, app: boolean): string {
  const on = /iPad/i.test(ua) ? 'an iPad' : /iPhone|CFNetwork|Darwin/i.test(ua) ? 'an iPhone' : /Android|okhttp/i.test(ua) ? 'an Android phone' : /Windows/i.test(ua) ? 'Windows' : /CrOS/.test(ua) ? 'a Chromebook' : /Macintosh|Mac OS X/i.test(ua) ? 'a Mac' : /Linux/i.test(ua) ? 'Linux' : '';
  if (app) return on.startsWith('an ') ? `The Ajar app on ${on}` : 'The Ajar app';
  const by = /Edg(e|A|iOS)?\//.test(ua) ? 'Edge' : /OPR\/|Opera/.test(ua) ? 'Opera' : /SamsungBrowser/.test(ua) ? 'Samsung Internet' : /Firefox|FxiOS/.test(ua) ? 'Firefox' : /Chrome|CriOS/.test(ua) ? 'Chrome' : /Safari/.test(ua) ? 'Safari' : 'A browser';
  return on ? `${by} on ${on}` : by;
}
