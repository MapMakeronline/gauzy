import {
	applyFirstRunPreset,
	FirstRunStore,
	presetLanguage,
	presetServerUrl,
	presetSetupConfig
} from './first-run-preset';

const GARD = { language: 'pl', serverUrl: 'https://czas-api.biurogard.com', awHost: 'http://localhost:5600' };

function fakeStore() {
	const written: { setting?: any; config?: any } = {};
	const target: FirstRunStore = {
		updateApplicationSetting: (values) => (written.setting = values),
		updateConfigSetting: (values) => (written.config = values)
	};
	return { written, target };
}

describe('presetLanguage', () => {
	it('keeps a language the apps are translated to', () => {
		expect(presetLanguage('pl')).toBe('pl');
		expect(presetLanguage(' pl ')).toBe('pl');
	});

	it('drops an empty or unknown language', () => {
		expect(presetLanguage('')).toBeUndefined();
		expect(presetLanguage(undefined)).toBeUndefined();
		expect(presetLanguage('xx')).toBeUndefined();
	});
});

describe('presetServerUrl', () => {
	it('keeps an http(s) address, without a trailing slash', () => {
		expect(presetServerUrl('https://czas-api.biurogard.com')).toBe('https://czas-api.biurogard.com');
		expect(presetServerUrl('https://czas-api.biurogard.com/')).toBe('https://czas-api.biurogard.com');
		expect(presetServerUrl('http://localhost:3000')).toBe('http://localhost:3000');
	});

	it('drops an empty address and anything that is not an http(s) address', () => {
		expect(presetServerUrl('')).toBeUndefined();
		expect(presetServerUrl(undefined)).toBeUndefined();
		expect(presetServerUrl('czas-api.biurogard.com')).toBeUndefined();
		expect(presetServerUrl('file:///c:/x')).toBeUndefined();
	});
});

describe('presetSetupConfig', () => {
	it('is what the timer wizard saves for a remote server with its defaults', () => {
		expect(presetSetupConfig('https://czas-api.biurogard.com')).toEqual({
			serverUrl: 'https://czas-api.biurogard.com',
			isLocalServer: false,
			db: 'better-sqlite',
			aw: true,
			awHost: 'http://localhost:5600',
			wakatime: true,
			gauzyWindow: false,
			timeTrackerWindow: true,
			isSetup: true
		});
	});
});

describe('applyFirstRunPreset', () => {
	it('new install: sets the language and the server, so the wizard is skipped', () => {
		const { written, target } = fakeStore();
		const result = applyFirstRunPreset(GARD, { settings: undefined, configs: undefined }, target);

		expect(written.setting).toEqual({ preferredLanguage: 'pl' });
		expect(written.config.serverUrl).toBe('https://czas-api.biurogard.com');
		expect(written.config.isLocalServer).toBe(false);
		expect(written.config.isSetup).toBe(true);
		expect(result.language).toBe('pl');
		expect(result.config).toBe(written.config);
	});

	it('new install whose default configuration is already stored (isSetup: false) still gets the server', () => {
		const { written, target } = fakeStore();
		applyFirstRunPreset(GARD, { settings: undefined, configs: { isSetup: false } }, target);
		expect(written.config.isSetup).toBe(true);
	});

	it('later starts: keeps the language and the server the person chose', () => {
		const { written, target } = fakeStore();
		const result = applyFirstRunPreset(
			GARD,
			{ settings: { preferredLanguage: 'en' }, configs: { isSetup: true } },
			target
		);

		expect(written).toEqual({});
		expect(result).toEqual({});
	});

	it('settings exist but setup was never finished: sets the server, leaves the language', () => {
		const { written, target } = fakeStore();
		applyFirstRunPreset(GARD, { settings: { preferredLanguage: 'en' }, configs: { isSetup: false } }, target);

		expect(written.setting).toBeUndefined();
		expect(written.config.serverUrl).toBe('https://czas-api.biurogard.com');
	});

	it('a build without a preset changes nothing (the wizard is shown as before)', () => {
		const { written, target } = fakeStore();
		expect(applyFirstRunPreset({ language: '', serverUrl: '' }, {}, target)).toEqual({});
		expect(applyFirstRunPreset(undefined, {}, target)).toEqual({});
		expect(written).toEqual({});
	});

	it('an invalid preset is ignored instead of being stored', () => {
		const { written, target } = fakeStore();
		applyFirstRunPreset({ language: 'xx', serverUrl: 'not a url' }, {}, target);
		expect(written).toEqual({});
	});
});
