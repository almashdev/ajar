# 0286 hub_reads: more staff pages in the hub, and the shared phone number (platform REQ-038)

- The hub can list six more pages: Audit log, Site health, Check-in visits, Data checks, Listings and Search Console. Each read runs through the door as the person who asks, so their role decides as on the page here.
- The list of check-in visits no longer carries the notes, photos and checklist of a visit. They stay on the visit's own page. The list never showed them.
- The shared phone number fills the empty setting, so Call us and Text us show on the contact page, in the footer and in the app. A number somebody typed stays. The setup step "Show the shared phone number" is done.
- Tests: `db/tests/99_hub_bridge.sql`, `db/tests/99_r4_checkins_lister_steps.sql`.

Migration: 0286_hub_reads (it was 0285, a number main used twice)
Guide: none, no step changed
