/**
 * GARD: the places where the timer used to lose working time without a word.
 *
 * - "Apply" in the change dialog when the old time log was stopped and the new one could not be started: the
 *   counter went on although the server ran nothing.
 * - A sleep of the computer stopped the timer for good.
 * - A timer restarted while it counted (update, crash, Windows shutdown) came back as a timer "of another
 *   device": no pencil, no time slots; or its time log ran on the server for hours.
 * - A start nobody clicked (midnight, back from inactivity) was refused because of a project/task mismatch.
 */
import { IgnitionState, TimerStartMode, TimeTrackerStore } from './+state/time-tracker.store';
import { TimeTrackerComponent } from './time-tracker.component';

const OWN_RUN_KEY = 'gard.timer.ownRun';
const MINUTE = 60 * 1000;

function tracker(overrides: Record<string, unknown> = {}) {
	const state = { running: true, remote: false };
	const timeTrackerStore = new TimeTrackerStore();
	const instance = Object.create(TimeTrackerComponent.prototype);
	const toggleStart = jest.fn(async (val: boolean) => {
		state.running = val;
	});
	Object.assign(instance, {
		electronService: { ipcRenderer: { invoke: jest.fn(), send: jest.fn() } },
		timeTrackerStore,
		timeTrackerFormService: { setState: jest.fn(), dropTaskOfAnotherProject: jest.fn(async () => false) },
		timeTrackerService: { toggleApiStop: jest.fn(async () => ({ id: 'log-1' })) },
		_store: { organizationId: 'org-1', tenantId: 'tenant-1' },
		_environment: { DESCRIPTION: 'Timer GARD' },
		_loggerService: { error: jest.fn(), info: jest.fn(), debug: jest.fn() },
		_auditLogService: { timerAuditLogInfo: jest.fn() },
		_toastrNotifier: { error: jest.fn(), warn: jest.fn() },
		_translateService: { instant: (key: string) => key },
		toggleStart,
		timerSubscription: null,
		isProcessingEnabled: false,
		loading: false,
		_stoppedForSleepAt: null,
		_sleepStop: null,
		_adoptOwnRun: false,
		_closingOwnRun: false,
		...overrides
	});
	Object.defineProperty(instance, 'start', { get: () => state.running });
	Object.defineProperty(instance, 'isRemoteTimer', { get: () => state.remote });
	return { instance, state, toggleStart, timeTrackerStore };
}

const BEFORE = { clientId: null, teamId: null, projectId: 'pOld', taskId: 'tOld', note: null };

describe('GARD: "Apply" failed (onRestartFailed)', () => {
	beforeEach(() => jest.useFakeTimers());
	afterEach(() => jest.useRealTimers());

	const fail = async (instance: any, error: unknown) => {
		const done = instance['onRestartFailed'](error, BEFORE);
		await jest.runAllTimersAsync();
		await done;
	};

	it('nothing was stopped on the server: the timer runs on with the previous selection', async () => {
		const { instance, toggleStart, timeTrackerStore } = tracker();
		timeTrackerStore.ignition({ state: IgnitionState.RESTARTING, mode: TimerStartMode.MANUAL });

		await fail(instance, new Error('Http failure response: 0 Unknown Error'));

		expect(instance.timeTrackerFormService.setState).toHaveBeenCalledWith(BEFORE);
		expect(timeTrackerStore.getValue().ignition.state).toBe(IgnitionState.STARTED);
		expect(toggleStart).not.toHaveBeenCalled();
		expect(instance._toastrNotifier.error).toHaveBeenCalledWith('TIMER_TRACKER.TOASTR.CHANGE_FAILED');
	});

	it('the old log was stopped, the new one not started: stops here without the API, then starts again with the NEW selection', async () => {
		const { instance, toggleStart } = tracker();
		const error = Object.assign(new Error('Http failure response: 0 Unknown Error'), { timerStoppedOnServer: true });

		await fail(instance, error);

		// stop: here only (onClick false = nothing sent to the server, which stopped already)
		expect(toggleStart.mock.calls[0].slice(0, 2)).toEqual([false, false]);
		// start: a regular start (API or offline), marked automatic
		expect(toggleStart.mock.calls[1]).toEqual([true, true, false, true]);
		// the new selection stays: the old one is NOT put back
		expect(instance.timeTrackerFormService.setState).not.toHaveBeenCalled();
		expect(instance._toastrNotifier.warn).toHaveBeenCalledWith('TIMER_TRACKER.TOASTR.CHANGE_RESTARTED');
		expect(instance._toastrNotifier.error).not.toHaveBeenCalled();
	});

	it('says the timer is stopped when it could not be started again', async () => {
		const { instance, state } = tracker();
		instance.toggleStart = jest.fn(async () => {
			state.running = false; // the stop works, the start does not
		});
		const error = Object.assign(new Error('offline'), { timerStoppedOnServer: true });

		await fail(instance, error);

		expect(instance.start).toBe(false);
		expect(instance._toastrNotifier.error).toHaveBeenCalledWith('TIMER_TRACKER.TOASTR.CHANGE_FAILED_STOPPED');
	});
});

describe('GARD: the computer woke up (onDeviceResume)', () => {
	beforeEach(() => jest.useFakeTimers());
	afterEach(() => jest.useRealTimers());

	const wake = async (instance: any) => {
		const done = instance['onDeviceResume']();
		await jest.runAllTimersAsync();
		await done;
	};

	it('starts the timer again after a short sleep', async () => {
		const { instance, state, toggleStart } = tracker({ _stoppedForSleepAt: Date.now() - 20 * MINUTE });
		state.running = false;

		await wake(instance);

		expect(toggleStart).toHaveBeenCalledWith(true, true, false, true);
		expect(instance._toastrNotifier.warn).not.toHaveBeenCalled();
	});

	it('after a long sleep the timer stays stopped and the employee is told, also by a system notification', async () => {
		const { instance, state, toggleStart } = tracker({ _stoppedForSleepAt: Date.now() - 9 * 60 * MINUTE });
		state.running = false;

		await wake(instance);

		expect(toggleStart).not.toHaveBeenCalled();
		expect(instance._toastrNotifier.warn).toHaveBeenCalledWith('TIMER_TRACKER.TOASTR.STOPPED_BY_SLEEP');
		expect(instance.electronService.ipcRenderer.send).toHaveBeenCalledWith(
			'notify',
			expect.objectContaining({ message: 'TIMER_TRACKER.TOASTR.STOPPED_BY_SLEEP' })
		);
	});

	it('does nothing when the sleep did not stop a timer, or the timer runs again already', async () => {
		const idle = tracker();
		idle.state.running = false;
		await wake(idle.instance);
		expect(idle.toggleStart).not.toHaveBeenCalled();

		const running = tracker({ _stoppedForSleepAt: Date.now() - MINUTE });
		await wake(running.instance);
		expect(running.toggleStart).not.toHaveBeenCalled();
	});

	it('tells the employee when the start after the wake-up did not work', async () => {
		const { instance, state } = tracker({ _stoppedForSleepAt: Date.now() - MINUTE });
		state.running = false;
		instance.toggleStart = jest.fn(async () => undefined); // refused (e.g. a required field is empty)

		await wake(instance);

		expect(instance._toastrNotifier.warn).toHaveBeenCalledWith('TIMER_TRACKER.TOASTR.STOPPED_BY_SLEEP');
	});
});

describe('GARD: a run of this computer left going on the server (takeOverOwnRun)', () => {
	const remote = (id: string) =>
		({
			running: true,
			lastLog: {
				id,
				projectId: 'p1',
				taskId: 't1',
				organizationContactId: 'c1',
				organizationTeamId: 'team1',
				description: 'note',
				version: '1',
				startedAt: '2026-12-14T08:00:00.000Z'
			}
		}) as any;

	beforeEach(() => localStorage.clear());

	it('a timer this computer did not start is mirrored, as before', async () => {
		const { instance } = tracker();
		expect(await instance['takeOverOwnRun'](remote('log-web'))).toBe('mirror');

		localStorage.setItem(OWN_RUN_KEY, JSON.stringify({ timeLogId: 'log-own', aliveAt: Date.now() }));
		expect(await instance['takeOverOwnRun'](remote('log-web'))).toBe('mirror');
		expect(instance._adoptOwnRun).toBe(false);
		expect(instance.timeTrackerService.toggleApiStop).not.toHaveBeenCalled();
	});

	it('its own run is carried on when the timer was away for a short time', async () => {
		const { instance } = tracker();
		localStorage.setItem(OWN_RUN_KEY, JSON.stringify({ timeLogId: 'log-own', aliveAt: Date.now() - 2 * MINUTE }));

		expect(await instance['takeOverOwnRun'](remote('log-own'))).toBe('adopt');

		expect(instance._adoptOwnRun).toBe(true);
		expect(instance.timeTrackerService.toggleApiStop).not.toHaveBeenCalled();
	});

	it('its own run is closed at the last moment the timer counted when it was away for long', async () => {
		const { instance } = tracker();
		const aliveAt = Date.now() - 9 * 60 * MINUTE;
		localStorage.setItem(OWN_RUN_KEY, JSON.stringify({ timeLogId: 'log-own', aliveAt }));

		expect(await instance['takeOverOwnRun'](remote('log-own'))).toBe('closed');

		expect(instance.timeTrackerService.toggleApiStop).toHaveBeenCalledWith(
			expect.objectContaining({ projectId: 'p1', taskId: 't1', stoppedAt: new Date(aliveAt) })
		);
		expect(localStorage.getItem(OWN_RUN_KEY)).toBeNull();
		expect(instance._toastrNotifier.warn).toHaveBeenCalledWith('TIMER_TRACKER.TOASTR.RUN_CLOSED_AFTER_BREAK');
		expect(instance._adoptOwnRun).toBe(false);
	});

	it('a close that failed keeps the note, so the next status check tries again, and nothing is mirrored', async () => {
		const { instance } = tracker();
		instance.timeTrackerService.toggleApiStop = jest.fn(async () => {
			throw new Error('offline');
		});
		localStorage.setItem(OWN_RUN_KEY, JSON.stringify({ timeLogId: 'log-own', aliveAt: Date.now() - 60 * MINUTE }));

		expect(await instance['takeOverOwnRun'](remote('log-own'))).toBe('closed');

		expect(localStorage.getItem(OWN_RUN_KEY)).not.toBeNull();
		expect(instance._toastrNotifier.warn).not.toHaveBeenCalled();
	});

	it('the note is written at a start by this computer, refreshed while it counts, and gone after the stop', () => {
		const { instance, state } = tracker();
		instance['noteOwnRun']('log-own');
		const written = JSON.parse(localStorage.getItem(OWN_RUN_KEY));
		expect(written.timeLogId).toBe('log-own');

		localStorage.setItem(OWN_RUN_KEY, JSON.stringify({ timeLogId: 'log-own', aliveAt: 1 }));
		instance['beatOwnRun']();
		expect(JSON.parse(localStorage.getItem(OWN_RUN_KEY)).aliveAt).toBeGreaterThan(1);

		// a mirrored timer never refreshes it
		localStorage.setItem(OWN_RUN_KEY, JSON.stringify({ timeLogId: 'log-own', aliveAt: 1 }));
		state.remote = true;
		instance['beatOwnRun']();
		expect(JSON.parse(localStorage.getItem(OWN_RUN_KEY)).aliveAt).toBe(1);

		instance['forgetOwnRun']();
		expect(localStorage.getItem(OWN_RUN_KEY)).toBeNull();
	});
});

describe('GARD: a start nobody clicked and a task of another project (toggleTimer)', () => {
	function starting(automatic: boolean) {
		const { instance, state } = tracker();
		state.running = false;
		delete instance.toggleStart;
		instance.electronService.ipcRenderer.invoke = jest.fn(async () => ({ os: 'win32' }));
		instance.timeTrackerFormService.dropTaskOfAnotherProject = jest.fn(async () => true);
		Object.assign(instance, {
			_passedAllAuthorizations: () => true,
			validationField: () => true,
			startTimer: jest.fn(async () => undefined),
			refreshTimer: jest.fn()
		});
		return { instance, run: () => instance['toggleTimer'](true, true, false, automatic) };
	}

	it('a click is refused: the employee picks a task of the project', async () => {
		const { instance, run } = starting(false);
		await run();
		expect(instance.startTimer).not.toHaveBeenCalled();
		expect(instance._toastrNotifier.warn).toHaveBeenCalledWith('TIMER_TRACKER.TOASTR.TASK_NOT_OF_PROJECT');
	});

	it('an automatic start goes on without the task instead of leaving the employee without a timer', async () => {
		const { instance, run } = starting(true);
		await run();
		expect(instance.timeTrackerFormService.dropTaskOfAnotherProject).toHaveBeenCalled();
		expect(instance.startTimer).toHaveBeenCalledWith(true);
		expect(instance._toastrNotifier.warn).toHaveBeenCalledWith('TIMER_TRACKER.TOASTR.TASK_NOT_OF_PROJECT');
		instance.timerSubscription?.unsubscribe();
	});
});
