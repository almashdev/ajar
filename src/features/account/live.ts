// Is somebody filling in a form? Then a page waits with its update. Pure, so it is checked without a browser.
/** The forms a person typed in since they opened the page and did not send; `here` says whether one is still on the page. */
export class Typed<T> {
  private forms = new Set<T>();
  typed(f: T): void { this.forms.add(f); }
  sent(f: T): void { this.forms.delete(f); }
  clear(): void { this.forms.clear(); }
  open(here: (f: T) => boolean): boolean { for (const f of this.forms) if (!here(f)) this.forms.delete(f); return this.forms.size > 0; }
}
/** What a look at the server's key means: the first one is only remembered; a new one asks for an update, which waits while the page is in use. */
export function next(had: string | null, got: string, waits: boolean): { key: string; waits: boolean } { return { key: got, waits: waits || (had !== null && had !== got) }; }
