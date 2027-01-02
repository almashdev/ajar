# Every alert, To do and notice opens the exact row it is about (platform REQ-156, 0281)

- The alert about one thing opens that thing: a lister or listing to review, an order, a refund, an ID check, a dispute, a shop to source, a rent request. Where the record has a page of its own it opens that page; where it stands in a list, the page opens with that row first, outlined and in view (`?on=<id>`, kit 0.126.0). They opened the whole list.
- Renters and listers land on the request, the payout or the message itself.
- To dos that are open from before get the same address, where they say which row they were made for.
- A row that was finished since says so: "What this alert was about is no longer in the list below".
- In the app the row comes first too: every installed app.
- Check: `almash-alert-links` refuses a new alert that opens a list. `docs/notifications/links.json` names the pages that are right as they are (a setting, the health page), each with its reason.

Migration: 0281_alert_rows
Guide: none, a tap opens the same page with its row marked
