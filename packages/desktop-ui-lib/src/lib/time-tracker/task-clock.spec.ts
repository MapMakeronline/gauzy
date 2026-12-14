/**
 * GARD: the big counter shows the time of the task that runs now and starts again when the running timer is
 * changed to another task; "Today" and "Week" go on counting the whole session.
 */
import { BehaviorSubject } from 'rxjs';
import { taskClockOffset, taskClockSeconds } from './task-clock';
import { TimeTrackerComponent } from './time-tracker.component';

function component() {
	const send = jest.fn();
	const instance = Object.create(TimeTrackerComponent.prototype);
	Object.assign(instance, {
		electronService: { ipcRenderer: { send, invoke: jest.fn(async () => undefined) } },
		_errorHandlerService: { handleError: jest.fn() },
		_activityWatchViewService: { pingActivityWatchServer: jest.fn(async () => undefined) },
		_lastTotalWorkedToday$: new BehaviorSubject(3600),
		_lastTotalWorkedWeek$: new BehaviorSubject(7200),
		_timeRun$: new BehaviorSubject('00:00:00'),
		lastScreenCapture$: new BehaviorSubject({}),
		_lastTime: 0,
		_taskClockOffset: 0,
		_session: null,
		beatOwnRun: jest.fn(),
		resetAtMidnight: jest.fn(async () => undefined)
	});
	const clock = () => instance['_timeRun$'].getValue();
	const today = () => instance['_lastTotalWorkedToday$'].getValue();
	const week = () => instance['_lastTotalWorkedWeek$'].getValue();
	return { instance, clock, today, week };
}

describe('GARD: the counter of the task that runs now', () => {
	beforeEach(() => jest.spyOn(console, 'log').mockImplementation(() => undefined));
	afterEach(() => jest.restoreAllMocks());

	it('taskClockOffset: the seconds of the session at which the task started', () => {
		expect(taskClockOffset('2026-12-14T08:00:00Z', '2026-12-14T08:10:30Z')).toBe(630);
		expect(taskClockOffset('2026-12-14T08:00:00Z', '2026-12-14T08:00:00.400Z')).toBe(0);
		// never negative, and 0 when a moment is missing
		expect(taskClockOffset('2026-12-14T08:00:00Z', '2026-12-14T07:00:00Z')).toBe(0);
		expect(taskClockOffset(null, '2026-12-14T07:00:00Z')).toBe(0);
		expect(taskClockOffset('2026-12-14T08:00:00Z', undefined)).toBe(0);
	});

	it('taskClockSeconds: the seconds of the session less the offset, never below 0', () => {
		expect(taskClockSeconds(700, 630)).toBe(70);
		expect(taskClockSeconds(700, 0)).toBe(700);
		expect(taskClockSeconds(10, 630)).toBe(0);
	});

	it('before any change the counter shows the seconds of the session', async () => {
		const { instance, clock } = component();

		await instance.setTime({ second: 125 });

		expect(clock()).toBe('00:02:05');
	});

	it('a change of the task starts the counter again; the day and the week go on from where they were', async () => {
		const { instance, clock, today, week } = component();
		await instance.setTime({ second: 600 }); // ten minutes of the first task
		expect([clock(), today(), week()]).toEqual(['00:10:00', 4200, 7800]);

		// the task is changed 10 minutes into the session (the old log stops and the new one starts at 08:10)
		instance['carryOnSession'](undefined, {
			previous: { startedAt: '2026-12-14T08:00:00.000Z', stoppedAt: '2026-12-14T08:10:00.000Z' },
			current: { startedAt: '2026-12-14T08:10:00.000Z' },
			params: {}
		});
		expect(clock()).toBe('00:00:00');
		expect([today(), week()]).toEqual([4200, 7800]);

		await instance.setTime({ second: 601 });
		await instance.setTime({ second: 675 });

		expect(clock()).toBe('00:01:15');
		// 75 more seconds of work: the totals count every second of the session, once
		expect([today(), week()]).toEqual([4275, 7875]);
	});

	it('a second change counts from the second task, and a break that started in the past shows its own time', async () => {
		const { instance, clock, today } = component();
		await instance.setTime({ second: 600 });
		instance['carryOnSession'](undefined, {
			previous: { startedAt: '2026-12-14T08:00:00.000Z', stoppedAt: '2026-12-14T08:10:00.000Z' },
			current: { startedAt: '2026-12-14T08:10:00.000Z' },
			params: {}
		});
		await instance.setTime({ second: 1800 }); // 08:30
		expect(clock()).toBe('00:20:00');

		// the break is noticed at 08:30 and counts from 08:15 (the last activity)
		instance['carryOnSession'](instance['_session'].clone(), {
			previous: { startedAt: '2026-12-14T08:10:00.000Z', stoppedAt: '2026-12-14T08:15:00.000Z' },
			current: { startedAt: '2026-12-14T08:15:00.000Z' },
			params: {}
		});
		expect(clock()).toBe('00:15:00');

		await instance.setTime({ second: 1830 });
		expect(clock()).toBe('00:15:30');
		expect(today()).toBe(3600 + 1830);
	});
});
