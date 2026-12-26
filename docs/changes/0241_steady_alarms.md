# 0241 Alarms are steady (REQ-112)

- On Dec 26 self-heal put the build before back ten minutes after a release: 27 errors, 9 in one minute and 18 in another, one code path, none before or after. The cause, found later that day, was a search without a real word (2026-12-26-odd-searches.md); a build that is broken as a whole fails minute after minute. The step back now needs errors in three minutes or more (kit 0.108.2).
- Site health's "emails have waited" counts mail that is tried again and again. Each try moved it later, so it never looked late.
- An alert about email goes to the portal and the phone, not by email.

Rollback: patch `app.heal_signals` and `app.api_tick_health` back with the old text of the migration.
