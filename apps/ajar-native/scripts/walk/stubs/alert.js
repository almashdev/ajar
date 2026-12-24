// The walk only: react-native-web's Alert does nothing, so a confirmation uses the browser's.
const stub = { alert(title, body, buttons = []) { const no = buttons.find((b) => b.style === 'cancel'); const yes = buttons.find((b) => b !== no); if (!buttons.length) return; (window.confirm(`${title}\n${body ?? ''}`) ? yes : no ?? yes)?.onPress?.(); } };
export default stub;
