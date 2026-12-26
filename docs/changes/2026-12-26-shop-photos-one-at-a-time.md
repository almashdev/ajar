# Photos of rental businesses are asked for one at a time

Platform REQ-129. No migration. Kit 0.112.2.

- A business's website turns away a reader that asks for many photos at once, and one refusal hid a photo for ten minutes. The site now asks one website for one photo at a time, with up to three tries.
- Our copies are kept on the server's folder for copies, so a release no longer empties them.

Test: packages/kit/src/supply/photo-cache.test.ts (in the kit).
