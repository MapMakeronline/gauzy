/**
 * GARD: neither locking the screen nor a sleep of the computer stops the timer or takes time away (decision of the
 * owners, 2026-12-14). The timer used to stop silently and for good: the employee unlocked the computer and went on
 * working without a timer. Time away from the keyboard switches the timer to the task "Przerwa" instead
 * (idle-break-watcher.spec.ts).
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
import { RemoteTrackingSleep } from './strategies/concretes/remote-tracking-sleep';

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

	it('a sleep and the wake-up leave a running timer alone: it counts on', () => {
		mockPowerMonitor.emit('suspend');
		expect(mockStrategy.pause).not.toHaveBeenCalled();
		expect(manager.suspendDetected).toBe(false);

		mockPowerMonitor.emit('resume');
		expect(mockStrategy.resume).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});

	it('a sleep behind the lock screen, and the unlock, leave a running timer alone', () => {
		mockPowerMonitor.emit('lock-screen');
		mockPowerMonitor.emit('suspend');
		mockPowerMonitor.emit('resume');
		mockPowerMonitor.emit('unlock-screen');
		expect(mockStrategy.pause).not.toHaveBeenCalled();
		expect(mockStrategy.resume).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});

	it('a timer mirrored from another device stops being mirrored for the sleep, and is mirrored again after it', () => {
		manager.trackingSleep = { strategy: new RemoteTrackingSleep({ webContents: { send, removeAllListeners: jest.fn() } } as any) };
		mockPowerMonitor.emit('suspend');
		expect(send).toHaveBeenCalledWith('sleep_remote_lock', true);

		mockPowerMonitor.emit('resume');
		expect(send).toHaveBeenLastCalledWith('sleep_remote_lock', false);
		expect(send).toHaveBeenCalledTimes(2);
	});

	it('what the employee answers in the inactivity window can still stop the timer (pauseTracking)', () => {
		manager.pauseTracking();
		expect(mockStrategy.pause).toHaveBeenCalledTimes(1);
	});

	it('a sleep with the timer stopped changes nothing and announces nothing', () => {
		mockTimerStarted = false;
		mockPowerMonitor.emit('suspend');
		mockPowerMonitor.emit('resume');
		expect(mockStrategy.pause).not.toHaveBeenCalled();
		expect(send).not.toHaveBeenCalled();
	});
});
