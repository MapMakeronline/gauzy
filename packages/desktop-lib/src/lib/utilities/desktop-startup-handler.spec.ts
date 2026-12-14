/**
 * After a version change the desktop apps ask whether to remove the local database. For an application that updates
 * itself that question came back after every update, and "Remove" deleted the time not uploaded yet and signed the
 * person out. The timer starts with `keepDatabase` and is never asked.
 */
jest.mock(
	'electron',
	() => ({
		app: { getVersion: () => '0.2.0', getPath: () => 'C:/data' },
		dialog: { showMessageBox: jest.fn(async () => ({ response: 0 })) }
	}),
	{ virtual: true }
);
jest.mock('../desktop-store', () => ({
	LocalStore: { getStore: jest.fn(), updateAuthSetting: jest.fn(), updateConfigProject: jest.fn() }
}));
jest.mock('../translation', () => ({ TranslateService: { instant: (key: string) => key } }));
jest.mock('node:fs', () => ({ existsSync: jest.fn(() => true), unlinkSync: jest.fn() }));
jest.mock('../offline/databases', () => ({ ProviderFactory: { instance: null } }), { virtual: true });

import { handleDesktopStartup } from './desktop-startup-handler';

const getStore: jest.Mock = jest.requireMock('../desktop-store').LocalStore.getStore;
const showMessageBox: jest.Mock = jest.requireMock('electron').dialog.showMessageBox;
const unlinkSync: jest.Mock = jest.requireMock('node:fs').unlinkSync;

describe('handleDesktopStartup', () => {
	beforeEach(() => {
		jest.clearAllMocks();
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		// the version stored by the previous run differs from the running one: an update just happened
		getStore.mockReturnValue({ version: '0.1.0' });
	});
	afterEach(() => jest.restoreAllMocks());

	it('with keepDatabase never asks and never removes the database after an update', async () => {
		const response = await handleDesktopStartup({ keepDatabase: true });

		expect(response).toBe(1);
		expect(showMessageBox).not.toHaveBeenCalled();
		expect(unlinkSync).not.toHaveBeenCalled();
	});

	it('without the option still asks after a version change (the other desktop apps)', async () => {
		await handleDesktopStartup();

		expect(showMessageBox).toHaveBeenCalledTimes(1);
	});

	it('asks nothing on a first run', async () => {
		getStore.mockReturnValue(undefined);

		expect(await handleDesktopStartup()).toBe(1);
		expect(showMessageBox).not.toHaveBeenCalled();
	});
});
