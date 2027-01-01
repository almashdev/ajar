# Amounts with a comma on the website, and "Saved." in the app (platform REQ-120)

- Website, kit 0.121.27: on a phone whose region writes 12,50 an amount box has a comma key and no point. `<Amounts />` in `src/app/layout.tsx` puts the amount right when the person leaves the box or sends the form, on every page and for every role.
- Three staff boxes that may be below zero (sponsored credit, a credit correction, a price rule in percent) open the full keyboard, because the number keys have no minus.
- App, kit 0.121.28: after "Save my item" the page is read again. One line more or less above the form threw the form away with its "Saved.", so the lister never saw that it was saved, and the page moved. The form now keeps its own key. Needs a new app build.
- Kit 0.121.29: a button pressed twice in a hurry sends its form once, on every page (platform REQ-149). No button of this site is meant to send the same form twice within a second.
