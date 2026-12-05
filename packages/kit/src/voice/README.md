# @almash/kit/voice

Calls in the browser on the shared line through Twilio Voice (ported from the reference rental platform's release 44).
Owned by the hub: every business's staff call from the hub portal; a business never holds the Twilio keys. A business's
Call button asks the hub for a call intent (`requestHubCall` in `@almash/kit/comms`) and opens the hub page it returns.

- `twilio.ts` (`@almash/kit/voice`, server and browser): Twilio's request signature (`verifyTwilioSignature`, fail closed
  without a token or a header), our per-call token (`callToken`, `verifyCallToken`), the access token with a Voice grant
  (`voiceAccessToken`), the staff identity (`staffIdentity`, `identityUser`), E.164 (`toE164`), the TwiML of a call placed
  in the browser (`bridgeTwiml`), of an incoming call ringing the browsers online (`ringBrowsersTwiml`, at most 10) and of
  nobody answering (`noAnswerTwiml`: a forward to a number an Admin set, never a staff member's own, or a short message),
  and the addresses Twilio may have signed behind a TLS-ending proxy (`signedUrlCandidates`). `twilioReady` names a
  missing or misplaced secret.
- `client.ts` (`@almash/kit/voice/client`, browser): the page's one phone. `configureVoice({ sdk, endpoint, appName })`,
  `startVoice()` (registers for incoming calls only when the server says this person rings), `placeCall({ number | intent })`,
  `answer`, `decline`, `hangUp`, `toggleMute`, `sendDigit`, and the state for a bar (`subscribeVoice`, `voiceState`).
- `voice.css` (`@almash/kit/voice/voice.css`): the styles of the call bar (`.vd`). The bar itself is the hub's
  `hub/src/components/VoiceDock.tsx` (React lives in the app: the kit stays free of a React install for the hub's build).

Wire up (the hub): the SDK file self-hosted under `public/vendor/twilio-voice-sdk-<version>/`; CSP `connect-src` adds
`wss://*.twilio.com https://eventgw.twilio.com https://sdk.twilio.com` on portal pages and `Permissions-Policy` allows
`microphone=(self)`; secrets `TWILIO_ACCOUNT_SID`, `TWILIO_API_KEY`, `TWILIO_API_SECRET`, `TWILIO_AUTH_TOKEN` (required:
every webhook is checked), optional `TWILIO_CALLER_ID` and `TWILIO_TWIML_APP_SID`. No call-recording notice.
