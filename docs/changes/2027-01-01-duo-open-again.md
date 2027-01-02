# The app's Duo check closes and opens the phone again (REQ-120, platform REQ-145)

- Kit 0.121.16 in the site and the app: the app stays open when an iPhone Duo is opened again with a page on screen; typed letters keep their order; on a phone the chat's line hides while a page button is under it; the test finger works on an opened Duo.
- `apps/ajar-native/scripts/sim/typing/run.sh`: with words typed and not saved, the Duo is closed and opened twice. The run fails when the words are gone, or when the iPhone left a crash report with the app's name.
- Guide: none, no step changed.
