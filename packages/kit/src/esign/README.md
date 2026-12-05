# @almash/kit/esign
Electronic signatures: agreement versions that never change, one sign request per person by tokenised link, a signature accepted only for the exact text shown (its SHA-256), evidence that is append only and chained, and the signed PDF with a certificate of completion made afterwards by a job. Typed or drawn only: there is no paper signature.

- `content.ts`: `mergeFields`, `toBlocks`, `prepareContent` (the blocks to show and the content key), `signatureCheck`, `CONSENT_TEXT`.
- `flow.ts`: `createSignRequest`, `signPage`, `completeSignature`, `fileSignedCopy`, `runPdfJobs`, `signedCopyHandler`.
- `pdf.ts`: `agreementPdf` and `appendCertificate` (pdf-lib, loaded only when used; deterministic).

Wire up:
- Copy sql/esign.sql.tmpl as a migration (after platform.sql.tmpl). Add `pdf-lib` to the app.
- Publish each agreement with `app.agreement_publish` (text with `{{fields}}`; `# ` title, `## ` heading, `- ` list item).
- The sign page `/sign/[token]`: `signPage`, show the blocks, then `completeSignature` with the request's IP and user agent.
- The tick calls `runPdfJobs(db, { signed_copy: signedCopyHandler(db, store, { verifyUrl }) })`; files go to kit/storage under `documents/signed/`.
- Serve a document through the app after a permission check, or by a short `signFileUrl` link (kit/storage). A public `/verify` page may call `app.document_verify(sha256)`.

Tests: `npm test`, and `npm run test:sql` (the whole flow against the database it builds).
