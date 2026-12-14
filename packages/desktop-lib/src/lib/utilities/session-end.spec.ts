/**
 * GARD: at a Windows shutdown the running timer is stopped without the "stop and quit?" question nobody can
 * answer any more. Electron cannot run here: the window and the store are stand-ins.
 */
let mockTimerStarted = true;
jest.mock('electron', () => ({ BrowserWindow: class {} }), { virtual: true });
jest.mock('../desktop-store', () => ({ LocalStore: { getStore: () => ({ timerStarted: mockTimerStarted }) } }));

import { EventEmitter } from 'events';
import { stopTimerOnSessionEnd } from './session-end';

function fakeWindow(destroyed = false) {
	const send = jest.fn();
	const window: any = Object.assign(new EventEmitter(), { isDestroyed: () => destroyed, webContents: { send } });
	return { window, send };
}

describe('stopTimerOnSessionEnd (GARD)', () => {
	const platform = Object.getOwnPropertyDescriptor(process, 'platform');
	const setPlatform = (value: string) => Object.defineProperty(process, 'platform', { value, configurable: true });

	beforeEach(() => {
		mockTimerStarted = true;
		setPlatform('win32');
	});
	afterAll(() => Object.defineProperty(process, 'platform', platform));

	it('asks the window to stop a running timer when the Windows session ends', () => {
		const { window, send } = fakeWindow();
		stopTimerOnSessionEnd(window);
		window.emit('session-end');
		expect(send).toHaveBeenCalledWith('emergency_stop');
	});

	it('does nothing when the timer does not run', () => {
		mockTimerStarted = false;
		const { window, send } = fakeWindow();
		stopTimerOnSessionEnd(window);
		window.emit('session-end');
		expect(send).not.toHaveBeenCalled();
	});

	it('does not write to a destroyed window, and ignores a missing one', () => {
		const { window, send } = fakeWindow(true);
		stopTimerOnSessionEnd(window);
		expect(() => window.emit('session-end')).not.toThrow();
		expect(send).not.toHaveBeenCalled();
		expect(() => stopTimerOnSessionEnd(null)).not.toThrow();
	});

	it('is Windows only', () => {
		setPlatform('linux');
		const { window } = fakeWindow();
		stopTimerOnSessionEnd(window);
		expect(window.listenerCount('session-end')).toBe(0);
	});
});
