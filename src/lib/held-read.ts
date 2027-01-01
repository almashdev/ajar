// A heavy public figure that changes slowly: read in the background, one read at a time however many people ask, and what was
// read last is handed out at once. A failed read keeps the old answer and is tried again after a minute.
const RETRY_MS = 60_000;
export function heldRead<T>(freshMs: number, load: () => Promise<T>): (now?: number) => T | undefined {
  let value: T | undefined, next = 0, busy = false;
  return (now = Date.now()) => {
    if (!busy && now >= next) {
      busy = true;
      load().then((v) => { value = v; next = now + freshMs; }, () => { next = now + RETRY_MS; }).finally(() => { busy = false; });
    }
    return value;
  };
}
