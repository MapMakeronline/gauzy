/**
 * GARD: nothing that signs a user in goes to a log.
 *
 * The timer logged whole packets of data ("Capturing Screen and Sending Activities Start...", the settings, the
 * configuration), and those carry the access token of the employee: anyone handed a log file (for support, in a
 * bug report) could act as that employee in the API until the token ran out.
 *
 * `redactSecrets()` gives a copy of a value with every secret replaced by `[redacted]`: the fields named like a
 * secret at any depth, and inside texts a `Bearer ...` header, a JSON `"token":"..."` pair and anything that looks
 * like a JWT. The value itself is never changed (the program still needs the token).
 */
export const REDACTED = '[redacted]';

/** The field names (letters and digits only, lower case) whose values are never logged. */
const SECRET_KEYS = new Set([
	'token',
	'accesstoken',
	'refreshtoken',
	'idtoken',
	'authtoken',
	'bearertoken',
	'authorization',
	'password',
	'newpassword',
	'oldpassword',
	'confirmpassword',
	'hash',
	'secret',
	'clientsecret',
	'apikey',
	'apisecret',
	'cookie',
	'setcookie'
]);

const MAX_DEPTH = 8;

const JWT = /\beyJ[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]{5,}\.[A-Za-z0-9_-]*/g;
const BEARER = /\b(Bearer)\s+[A-Za-z0-9._~+/=-]{8,}/gi;
const JSON_PAIR =
	/("(?:token|access_?token|refresh_?token|id_?token|authorization|password|secret|client_?secret|api_?key)"\s*:\s*)"(?:[^"\\]|\\.)*"/gi;

function isSecretKey(key: string): boolean {
	return SECRET_KEYS.has(key.replace(/[^A-Za-z0-9]/g, '').toLowerCase());
}

function redactText(text: string): string {
	if (text.length < 8) {
		return text;
	}
	return text.replace(JSON_PAIR, `$1"${REDACTED}"`).replace(BEARER, `$1 ${REDACTED}`).replace(JWT, REDACTED);
}

function isPlain(value: object): boolean {
	const prototype = Object.getPrototypeOf(value);
	return prototype === Object.prototype || prototype === null;
}

function redact(value: unknown, depth: number, seen: WeakSet<object>): unknown {
	if (typeof value === 'string') {
		return redactText(value);
	}
	if (!value || typeof value !== 'object') {
		return value;
	}
	if (value instanceof Error) {
		const message = redactText(value.message ?? '');
		if (message === value.message) {
			return value;
		}
		const copy = new Error(message);
		copy.name = value.name;
		copy.stack = value.stack ? redactText(value.stack) : value.stack;
		return copy;
	}
	// Images, dates, class instances: logged as they are (no secrets are kept in them, and copying a screenshot
	// for every log line would cost memory).
	if (!Array.isArray(value) && !isPlain(value)) {
		return value;
	}
	if (seen.has(value) || depth >= MAX_DEPTH) {
		return Array.isArray(value) ? '[...]' : '{...}';
	}
	seen.add(value);
	if (Array.isArray(value)) {
		return value.map((item) => redact(item, depth + 1, seen));
	}
	const copy: Record<string, unknown> = {};
	for (const [key, item] of Object.entries(value)) {
		copy[key] = isSecretKey(key) && item !== null && item !== undefined && item !== '' ? REDACTED : redact(item, depth + 1, seen);
	}
	return copy;
}

/**
 * A copy of the value that can be logged: see the note at the top of this file.
 *
 * @param value Anything handed to a log function.
 */
export function redactSecrets<T>(value: T): T {
	try {
		return redact(value, 0, new WeakSet()) as T;
	} catch {
		return '[not logged: the value could not be checked for secrets]' as unknown as T;
	}
}
