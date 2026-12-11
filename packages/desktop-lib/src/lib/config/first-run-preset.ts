import { DesktopSetupConfig, LanguagesEnum } from '@gauzy/contracts';
import { IConfig } from '@gauzy/desktop-core';

/**
 * A build can carry a preset for the first run of a desktop app (GARD Timer: Polish, our own server), so
 * the person who installs it is not asked for a language and a server by the setup wizard.
 *
 * The preset is only a starting point. The language is written once, when the app has no settings yet, and
 * the server only while the app was never set up: what the person picks later in Settings stays.
 */
export interface FirstRunPreset {
	/** Language code of the app on a new install (one of LanguagesEnum); empty keeps the app's own default. */
	language?: string;
	/** Address of the server the app connects to without the setup wizard; empty keeps the wizard. */
	serverUrl?: string;
	/** Address of ActivityWatch on this computer, as the setup wizard would save it. */
	awHost?: string;
}

/**
 * The stored configuration of an app that uses a remote server: what the setup wizard saves, without the
 * JWT secrets (those belong to the server an app runs itself; a remote server has its own).
 */
export type FirstRunSetupConfig = Omit<DesktopSetupConfig, 'secret' | 'port'>;

/** What the app has stored when it starts. */
export interface FirstRunState {
	/** The stored application settings (`appSetting`), none on a new install. */
	settings?: unknown;
	/** The stored server configuration (`configs`), none on a new install. */
	configs?: { isSetup?: boolean } | null;
}

/** The parts of the local store the preset is written to. */
export interface FirstRunStore {
	updateApplicationSetting(values: { preferredLanguage: string }): void;
	updateConfigSetting(values: Partial<IConfig>): void;
}

export interface FirstRunResult {
	/** The language written to the settings, if any. */
	language?: string;
	/** The server configuration written, if any: the app is set up and skips the wizard. */
	config?: FirstRunSetupConfig;
}

const DEFAULT_AW_HOST = 'http://localhost:5600';

/** The preset language, or nothing when it is not a language the apps are translated to. */
export function presetLanguage(language?: string): string | undefined {
	const code = (language ?? '').trim();
	return (Object.values(LanguagesEnum) as string[]).includes(code) ? code : undefined;
}

/** The preset server address without a trailing slash, or nothing when it is not an http(s) address. */
export function presetServerUrl(serverUrl?: string): string | undefined {
	const value = (serverUrl ?? '').trim();
	if (!value) {
		return undefined;
	}
	try {
		const url = new URL(value);
		if (url.protocol !== 'http:' && url.protocol !== 'https:') {
			return undefined;
		}
		return value.replace(/\/+$/, '');
	} catch {
		return undefined;
	}
}

/**
 * The configuration the setup wizard of the Desktop Timer saves when the person keeps its defaults and
 * picks a remote server: the timer window only, the local sqlite database, ActivityWatch and Wakatime on.
 */
export function presetSetupConfig(serverUrl: string, awHost?: string): FirstRunSetupConfig {
	return {
		serverUrl,
		isLocalServer: false,
		db: 'better-sqlite',
		aw: true,
		awHost: awHost || DEFAULT_AW_HOST,
		wakatime: true,
		gauzyWindow: false,
		timeTrackerWindow: true,
		isSetup: true
	};
}

/**
 * Writes the preset of the build to the local store. Call it at startup, after the default settings of a
 * new install are in place and before the stored configuration is read.
 *
 * - language: only on a new install (no settings were stored), so a language chosen later is kept;
 * - server: only while the app is not set up, so a server chosen in Settings (or in the wizard of an
 *   earlier version) is kept.
 */
export function applyFirstRunPreset(preset: FirstRunPreset, state: FirstRunState, target: FirstRunStore): FirstRunResult {
	const result: FirstRunResult = {};

	const language = presetLanguage(preset?.language);
	if (language && !state?.settings) {
		target.updateApplicationSetting({ preferredLanguage: language });
		result.language = language;
	}

	const serverUrl = presetServerUrl(preset?.serverUrl);
	if (serverUrl && !state?.configs?.isSetup) {
		const config = presetSetupConfig(serverUrl, preset?.awHost);
		target.updateConfigSetting(config);
		result.config = config;
	}

	return result;
}
