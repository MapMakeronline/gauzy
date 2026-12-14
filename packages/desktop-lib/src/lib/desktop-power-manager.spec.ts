/**
 * GARD: locking the screen must not stop the timer (it used to, silently and for good: the employee unlocked the
 * computer and went on working without a timer). Only a sleep of the computer stops it, and the window is told
 * when the computer is awake and unlocked again, so it can start the timer again.
 *
 * Electron cannot run here: electron, the logger, the store and the sleep strategies are mocked.
 */
const mockPowerMonitor = new (jest.requireActual('events').EventEmitter)();
const mockStrategy = { pause: jest.fn(), resume: jest.fn(), dispose: jest.fn() };
let mockTimerStarted = true;

jest.mock('electron', () => ({ powerMonitor: mockPowerMonitor, BrowserWindow: class {} }), { virtual: true });
jest.mock('@gauzy/desktop-core', () => ({ logger: { info: jest.fn(), error: jest.fn() } }), { virtual: true });
jest.mock('./contexts', () => ({ TrackingSleep: class { strategy = mockStrategy; } }));
jest.mock('./desktop-store', () => ({
	LocalStore: { getStore: () => ({ timerStarted: mockTimerStarted }) }
}));

import { DesktopPowerManager } from './desktop-power-manager';

describe('DesktopPowerManager (GARD: lock screen and sleep)', () => {
	let send: jest.Mock;
	let manager: DesktopPowerManager;

	beforeEach(() => {
		mockTimerStarted = true;
		mockStrategy.pause.mockClear();
		mockStrategy.resume.mockClear();
		send = jest.fn();
		manager = new DesktopPowerManager({ isDestroyed: () => false, webContents: { send } } as any);
	});

	afterEach(() => manager.dispose());

	it('locking and unlocking the screen leaves a running timer alone', () => {
		mockPowerMonitor.emit('lock-screen');
		expect(mockStrategy.pause).not.toHaveBeenCalled();
		expect(manager.suspendDetected).toBe(false);

		mockPowerMonitor.emit('unlock-screen');
		expect(mockStrategy.resume).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});

	it('a sleep pauses the timer, and the wake-up tells the window', () => {
		mockPowerMonitor.emit('suspend');
		expect(mockStrategy.pause).toHaveBeenCalledTimes(1);

		mockPowerMonitor.emit('resume');
		expect(mockStrategy.resume).toHaveBeenCalledTimes(1);
		expect(send).toHaveBeenCalledWith('device_resume');
	});

	it('a wake-up behind the lock screen tells the window only when the computer is unlocked', () => {
		mockPowerMonitor.emit('lock-screen');
		mockPowerMonitor.emit('suspend');
		mockPowerMonitor.emit('resume');
		expect(send).not.toHaveBeenCalled();

		mockPowerMonitor.emit('unlock-screen');
		expect(send).toHaveBeenCalledWith('device_resume');
		expect(send).toHaveBeenCalledTimes(1);
	});

	it('a sleep with the timer stopped changes nothing and announces nothing', () => {
		mockTimerStarted = false;
		mockPowerMonitor.emit('suspend');
		mockPowerMonitor.emit('resume');
		expect(mockStrategy.pause).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});

	it('a destroyed window is not written to', () => {
		manager.window = { isDestroyed: () => true, webContents: { send } } as any;
		mockPowerMonitor.emit('suspend');
		expect(() => mockPowerMonitor.emit('resume')).not.toThrow();
		expect(send).not.toHaveBeenCalled();
	});
});
