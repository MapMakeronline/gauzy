export default interface IUpdaterConfig {
	typeRelease: string;
	repository: string;
	owner: string;
	/**
	 * Only releases whose tag starts with this text belong to this application (e.g. `timer-gard-v` for the
	 * tags `timer-gard-v0.2.0`). A repository that publishes several applications needs it: without it the
	 * updater takes the newest release of the repository, whichever application it is. Empty: every release.
	 */
	tagPrefix?: string;
}

