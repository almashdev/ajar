# The Live map a few seconds behind (REQ-112)

`app.live_map_now()` is a small read of who is on the site at this moment. The map asks for it every few seconds, on the website and in the phone app, and reads everything again when a lead or a request came in. Who may read the map stays as it was: Admin, Support and Marketing.

In the same release, on kit 0.81.0 and without a database change:

- Report a bug sends its pictures in the background, many from one pick, and the phone app has the same form for the team.
- The phone app has a bar at the top of every screen: the page's name, the way back and its buttons.
