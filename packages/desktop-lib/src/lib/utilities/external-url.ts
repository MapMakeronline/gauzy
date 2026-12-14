/**
 * GARD: which addresses the program may hand to Windows to open.
 *
 * `shell.openExternal()` starts whatever Windows has registered for the address: a `file:` address runs a
 * program, and several Windows-own address schemes have been used to run code. The windows of the timer could
 * ask for any address (the `open_browser` channel), so one line of script in a window was enough. Only web pages
 * are opened.
 *
 * @param url The address asked for.
 * @returns The address to open (normalised), or `null` when it must not be opened.
 */
export function externalWebUrl(url: unknown): string | null {
	if (typeof url !== 'string' || !url.trim() || url.length > 4096) {
		return null;
	}
	try {
		const parsed = new URL(url.trim());
		if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
			return null;
		}
		// user:password@host is how a link pretends to be another site
		if (parsed.username || parsed.password || !parsed.hostname) {
			return null;
		}
		return parsed.toString();
	} catch {
		return null;
	}
}
