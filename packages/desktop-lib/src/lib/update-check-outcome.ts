/**
 * GARD: what a failed update check means for the person who clicked "Check for update".
 *
 * With no release published for this build yet, the feed is the download folder of the running version's own tag,
 * which does not exist: electron-updater fails with `Cannot find channel "latest-x64.yml" update info: HttpError: 404`.
 * The settings page showed that as "Update error", which reads as a breakdown. It means there is nothing newer.
 */
export function isNoReleaseError(error: unknown): boolean {
	const text = String((error as any)?.stack ?? (error as any)?.message ?? error ?? '');
	const notFound = /\b404\b/.test(text) || /ERR_UPDATER_CHANNEL_FILE_NOT_FOUND|ERR_UPDATER_LATEST_VERSION_NOT_FOUND/.test(text);
	const aboutTheFeed = /Cannot find channel|latest[\w.-]*\.yml|No published versions|Cannot find latest release/i.test(text);
	return notFound && aboutTheFeed;
}

/** The `setting_page_ipc` message for a failed check: "you have the newest version", or "could not check". */
export function updateCheckFailureMessage(error: unknown): { type: 'update_not_available' } | { type: 'error_update'; data: unknown } {
	return isNoReleaseError(error) ? { type: 'update_not_available' } : { type: 'error_update', data: error };
}
