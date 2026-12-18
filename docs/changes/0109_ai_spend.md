# 0109: AI spend guard

From the kit (kit 0.35.1, almash REQ-107, CarmaCars REQ-861). Adds app.ai_served (each paid AI call with its cost), app.ai_spend_line (alert US$20, stop US$40, Admin may change) and the functions app.ai_served_add and app.ai_spend. The quiet blog job records its calls and waits at the stop line. Chat is plain code and calls no model.
