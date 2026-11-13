// What a component tells the beacon (the price shown, a step reached). The beacon loads once the page is idle, often
// after the price is already on screen: an event from before it started waits on the page (at most 20) and the beacon
// takes it when it starts.
export type TrackDetail = { k: string; d?: Record<string, string> };
type W = Window & { __almashTrack?: TrackDetail[]; __almashBeacon?: boolean };

export function emitTrack(detail: TrackDetail) {
  const w = window as W;
  if (!w.__almashBeacon) { (w.__almashTrack ??= []).push(detail); if (w.__almashTrack.length > 20) w.__almashTrack.shift(); return; }
  window.dispatchEvent(new CustomEvent('almash:track', { detail }));
}
/** The beacon has started: the events that waited, in order; later ones come as almash:track events. */
export function takeWaitingTracks(): TrackDetail[] {
  const w = window as W;
  w.__almashBeacon = true;
  const out = w.__almashTrack ?? [];
  w.__almashTrack = [];
  return out;
}
