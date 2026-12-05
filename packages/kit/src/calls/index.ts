// Kit calls (reference platform release 50, 5010 and 5011): in-site video calls (a weekly staff meeting, interviews)
// on a self-hosted LiveKit behind a provider seam: livekit, fake (CI and local) or off (the default until configured;
// pages offer the outside call link). Server: token.ts (node:crypto; import it only on the server). Browser:
// adapter.ts (openSession loads livekit-client only on a call page), CallRoom.tsx and calls.css.
export * from './adapter.ts';
