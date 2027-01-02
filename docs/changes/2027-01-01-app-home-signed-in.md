# The iPhone app's home page knows who is signed in (REQ-094, REQ-120)

- A signed-in person's home page on an iPhone was the visitor's: no name, and nothing of what waits for them. The films of the app at work showed it. Every other page was right.
- Cause: the app asked for `/v/`, the site redirected to `/v`, and an iPhone follows a redirect without the sign-in. Kit 0.121.3 never asks for an address that ends in "/".
- Films: the recorder writes a picture only when the screen changes, so a page that stood still was missing. The battery level now moves by one percent while it records. Trust and Safety opens the ID, a card marked as a sample, before the yes.
- Kit 0.121.6: on an open iPhone Duo the test finger scrolls the page itself and takes only photos of the phone's picker. A phone number field opens the number keyboard, and boxes on a touch screen no longer make an iPhone zoom in.
