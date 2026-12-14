/**
 * GARD: the switch to the task "Przerwa" after 15 minutes away from the keyboard and mouse (IdleBreakWatcher).
 * Electron cannot run here: `powerMonitor` and the logger are mocked, and the watcher is given the clock.
 */
const mockPowerMonitor = Object.assign(new (jest.requireActual('events').EventEmitter)(), {
	getSystemIdleTime: jest.fn(() => 0),
	getSystemIdleState: jest.fn(() => 'active')
});
jest.mock('electron', () => ({ powerMonitor: mockPowerMonitor, BrowserWindow: class {} }), { virtual: true });
jest.mock('@gauzy/desktop-core', () => ({ logger: { info: jest.fn(), error: jest.fn() } }), { virtual: true });

import { IDLE_BREAK_MINUTES, IdleBreakWatcher } from './idle-break-watcher';

const SECOND = 1000;
const MINUTE = 60 * SECOND;
const T0 = Date.parse('2026-12-14T10:00:00.000Z');

describe('GARD: IdleBreakWatcher', () => {
	let clock: number;
	let send: jest.Mock;
	let watcher: IdleBreakWatcher;
	/** The moment keyboard or mouse were last used, as the system knows it. */
	let lastInputAt: number;

	/** Lets `ms` pass, the watcher looking every 5 seconds. */
	function pass(ms: number) {
		for (let done = 0; done < ms; done += 5 * SECOND) {
			clock += 5 * SECOND;
			watcher.tick();
		}
	}
	const use = () => (lastInputAt = clock);
	/** Keyboard or mouse are used between two looks. */
	function useAndLook() {
		clock += 2 * SECOND;
		use();
		clock += 3 * SECOND;
		watcher.tick();
	}
	const breaks = () => send.mock.calls.filter(([channel]) => channel === 'gard_idle_break');
	const returns = () => send.mock.calls.filter(([channel]) => channel === 'gard_idle_return');

	beforeEach(() => {
		jest.useFakeTimers();
		clock = T0;
		lastInputAt = T0;
		mockPowerMonitor.getSystemIdleTime.mockImplementation(() => Math.floor((clock - lastInputAt) / SECOND));
		mockPowerMonitor.getSystemIdleState.mockReturnValue('active');
		send = jest.fn();
		watcher = new IdleBreakWatcher({ isDestroyed: () => false, webContents: { send } } as any, undefined, () => clock);
		watcher.start();
	});

	afterEach(() => {
		watcher.stop();
		jest.useRealTimers();
	});

	it('the limit is 15 minutes', () => {
		expect(IDLE_BREAK_MINUTES).toBe(15);
	});

	it('14:59 away: nothing; 15:00 away: the break, counted from the last moment at the computer', () => {
		pass(14 * MINUTE + 55 * SECOND);
		clock += 4 * SECOND; // 14:59
		watcher.tick();
		expect(send).not.toHaveBeenCalled();

		clock += 1 * SECOND; // 15:00
		watcher.tick();
		expect(breaks()).toEqual([['gard_idle_break', { since: new Date(T0).toISOString() }]]);
	});

	it('someone who keeps using the computer is never switched, however long', () => {
		for (let i = 0; i < 8 * 60; i++) {
			pass(MINUTE - 5 * SECOND);
			useAndLook();
		}
		expect(send).not.toHaveBeenCalled();
	});

	it('the break is told once for one absence, and the return once, without switching anything back', () => {
		pass(3 * 60 * MINUTE);
		expect(breaks()).toHaveLength(1);
		expect(returns()).toHaveLength(0);

		useAndLook();
		expect(returns()).toHaveLength(1);
		pass(10 * MINUTE);
		expect(returns()).toHaveLength(1);
		expect(breaks()).toHaveLength(1);
	});

	it('a locked screen is time away; the return is told only when the computer is unlocked', () => {
		mockPowerMonitor.getSystemIdleState.mockReturnValue('locked');
		pass(20 * MINUTE);
		expect(breaks()).toHaveLength(1);

		useAndLook(); // the password is being typed
		expect(returns()).toHaveLength(0);

		mockPowerMonitor.getSystemIdleState.mockReturnValue('active');
		useAndLook();
		expect(returns()).toHaveLength(1);
	});

	it('a sleep of the computer is time away: 5 minutes idle and 20 asleep is a break from the start of the idle time', () => {
		pass(5 * MINUTE);
		clock += 20 * MINUTE; // asleep: nobody looks
		lastInputAt = clock; // the key that woke the computer
		mockPowerMonitor.emit('resume');
		expect(breaks()).toEqual([['gard_idle_break', { since: new Date(T0).toISOString() }]]);

		pass(5 * SECOND);
		useAndLook();
		expect(returns()).toHaveLength(1);
	});

	it('a short sleep (under 15 minutes away in all) switches nothing', () => {
		pass(2 * MINUTE);
		clock += 10 * MINUTE;
		lastInputAt = clock;
		mockPowerMonitor.emit('resume');
		pass(5 * SECOND);
		useAndLook();
		pass(MINUTE);
		expect(send).not.toHaveBeenCalled();
	});

	it('a stopped watcher looks no more, and a destroyed window is not written to', () => {
		watcher.stop();
		clock += 30 * MINUTE;
		jest.advanceTimersByTime(30 * MINUTE);
		mockPowerMonitor.emit('resume');
		expect(send).not.toHaveBeenCalled();

		const gone = new IdleBreakWatcher({ isDestroyed: () => true, webContents: { send } } as any, undefined, () => clock);
		gone.start();
		clock += 30 * MINUTE;
		expect(() => gone.tick()).not.toThrow();
		expect(send).not.toHaveBeenCalled();
		gone.stop();
	});
});
