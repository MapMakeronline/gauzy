/** Whether the API accepts the value as a time zone: it checks with `@IsTimeZone()`, which asks `Intl` the same way. */
function isTimeZone(value: string): boolean {
	try {
		new Intl.DateTimeFormat(undefined, { timeZone: value });
		return true;
	} catch {
		return false;
	}
}

/**
 * The bare IANA name of a user's time zone. A profile may hold it with its offset, "Europe/Warsaw (UTC +01:00)",
 * which the API refuses with a 400. An empty or unknown zone gives the computer's own.
 */
export function toIanaTimeZone(value?: string | null): string {
	const name = (value ?? '').replace(/\([^)]*\)/g, '').trim();
	return name && isTimeZone(name) ? name : Intl.DateTimeFormat().resolvedOptions().timeZone;
}
