# 0228 Shop photos from our own address (REQ-051)

- A shop's photo is served by `/media/site/<item>/<n>` (kit `supply/photo-cache`), so no page, app view or data shows the shop's web address. A cached smaller copy, 400 MB at most.
- "Remove my photos" ends it at once on the server.

Rollback: restore `app.source_photo` from 0164 and deploy the commit before.
