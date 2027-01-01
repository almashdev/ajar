// a moment to read the screen: the tool has no step that only waits
var end = Date.now() + Number(typeof MS === 'undefined' ? 1500 : MS); while (Date.now() < end) { /* wait */ }
