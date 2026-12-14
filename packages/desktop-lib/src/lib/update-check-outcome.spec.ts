import { isNoReleaseError, updateCheckFailureMessage } from './update-check-outcome';

/**
 * GARD: "Sprawdź aktualizację" with no release published showed "Błąd aktualizacji" (Timer GARD 0.2.2, 14.12.2026).
 */
describe('GARD: a failed update check', () => {
	// the error logged by the installed 0.2.2
	const noRelease = new Error(
		'Cannot find channel "latest-x64.yml" update info: HttpError: 404 Not Found\n' +
			'"method: GET url: https://github.com/MapMakeronline/gauzy/releases/download/timer-gard-v0.2.2/latest-x64.yml?noCache=1k9qbchm2\\n\\n' +
			'Please double check that your authentication token is correct. Due to security reasons, actual status maybe not reported, but 404.\\n"'
	);

	it('a missing release (404 for latest-x64.yml) is "no update", not an error', () => {
		expect(isNoReleaseError(noRelease)).toBe(true);
		expect(updateCheckFailureMessage(noRelease)).toEqual({ type: 'update_not_available' });
	});

	it('the same error as text (it crosses IPC as a string) is recognized too', () => {
		expect(isNoReleaseError(String(noRelease))).toBe(true);
	});

	it.each([
		['no network', new Error('net::ERR_INTERNET_DISCONNECTED')],
		['a server fault', new Error('Cannot find channel "latest-x64.yml" update info: HttpError: 503 Service Unavailable')],
		['a broken download', new Error('sha512 checksum mismatch, expected abc, got def')],
		['a 404 of something else', new Error('HttpError: 404 Not Found, url: https://example.com/timer-gard-x64-0.2.3.exe')],
		['nothing', undefined]
	])('%s stays an error ("could not check")', (_, error) => {
		expect(isNoReleaseError(error)).toBe(false);
		expect(updateCheckFailureMessage(error)).toEqual({ type: 'error_update', data: error });
	});
});
