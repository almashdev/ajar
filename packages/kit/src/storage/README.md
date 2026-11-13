# @almash/kit/storage
S3-compatible object storage (R2, B2, S3) signed with SigV4; `putChecked` refuses bytes that are not what the name says; `MemoryStore` for tests; `safeKey` rejects path tricks.
Wire up: `STORAGE_ENDPOINT`, bucket and keys; serve files through the app after a permission check, never as a public bucket.
