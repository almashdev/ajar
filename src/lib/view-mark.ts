// The front of the act-as cookie while an Admin only looks at an account: the proxy turns uploads and other writes away before a route
// runs. Taking it off gains nothing: the hash of the whole value is what the database knows, and it refuses every write by itself.
export const VIEW_MARK = 'view.';
