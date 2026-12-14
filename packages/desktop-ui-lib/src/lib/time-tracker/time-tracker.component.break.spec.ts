/**
 * GARD (decision of the owners, 2026-12-14): after 15 minutes away from the keyboard and mouse the running timer
 * switches to the employee's task "Przerwa", project and task together, without stopping, and the break counts
 * from the last moment the employee was at the computer. Nothing switches back: the employee picks the task.
 * Without a task "Przerwa" nothing changes and the employee is told to add one.
 *
 * (When the 15 minutes are over is decided in the main process: desktop-lib, idle-break-watcher.spec.ts.)
 */
import { IgnitionState, TimeTrackerStore } from './+state/time-tracker.store';
import { TimeTrackerComponent } from './time-tracker.component';
import { recallBreakTask, rememberBreakTask } from './break-task';
import * as moment from 'moment';

const SINCE = '2026-12-14T10:00:00.000Z';
const WORK = { clientId: 'c1', teamId: '', projectId: 'pWork', taskId: 'tWork', note: 'prognoza' };
const BREAK = { id: 'tBreak', title: 'Przerwa', projectId: 'pInternal', createdAt: '2026-12-01T08:00:00Z' };

function tracker(options: { tasks?: unknown[]; offline?: boolean; organization?: Record<string, unknown> } = {}) {
	const state = { running: true, remote: false, offline: !!options.offline, form: { ...WORK } };
	const timeTrackerStore = new TimeTrackerStore();
	timeTrackerStore.ignition({ state: IgnitionState.STARTED });
	const instance = Object.create(TimeTrackerComponent.prototype);
	const order: string[] = [];
	const toggleStart = jest.fn(async (val: boolean) => {
		order.push(`${val ? 'start' : 'stop'}:${state.form.taskId}`);
		state.running = val;
	});
	const silentRestart = jest.fn(async (session: { at: Date }) => ({
		previous: { id: 'log-work', startedAt: '2026-12-14T08:00:00.000Z', stoppedAt: session.at.toISOString() },
		current: { id: 'log-break', startedAt: session.at.toISOString() },
		params: {},
		result: undefined
	}));
	const getPaginatedTasks = jest.fn(async (_request: any) => ({ items: options.tasks ?? [BREAK], total: 1 }));
	Object.assign(instance, {
		electronService: { ipcRenderer: { invoke: jest.fn(async () => undefined), send: jest.fn() } },
		timeTrackerStore,
		timeTrackerFormService: {
			getState: () => ({ ...state.form }),
			setState: jest.fn((data: typeof WORK) => (state.form = { ...state.form, ...data }))
		},
		timeTrackerService: { getPaginatedTasks },
		taskSelectorService: {},
		projectSelectorService: {},
		_store: { organizationId: 'org-1', tenantId: 'tenant-1', statuses: [], user: { employee: { id: 'emp-1' } } },
		userOrganization$: { getValue: () => options.organization ?? {} },
		_environment: { DESCRIPTION: 'Timer GARD' },
		_loggerService: { error: jest.fn(), info: jest.fn(), debug: jest.fn() },
		_auditLogService: { timerAuditLogInfo: jest.fn() },
		_errorHandlerService: { handleError: jest.fn() },
		_toastrNotifier: { error: jest.fn(), warn: jest.fn() },
		_translateService: {
			instant: (key: string, params?: Record<string, string>) => (params ? `${key}:${params.time}` : key)
		},
		toggleStart,
		silentRestart,
		timerSubscription: null,
		isProcessingEnabled: false,
		loading: false,
		_session: null,
		_breakSince: null,
		_breakTaskMissing: false,
		_switchingToBreak: false
	});
	Object.defineProperty(instance.taskSelectorService, 'selectedId', { get: () => state.form.taskId });
	Object.defineProperty(instance.projectSelectorService, 'selectedId', { get: () => state.form.projectId });
	Object.defineProperty(instance, 'start', { get: () => state.running });
	Object.defineProperty(instance, 'isRemoteTimer', { get: () => state.remote });
	Object.defineProperty(instance, '_isOffline', { get: () => state.offline });
	return { instance, state, toggleStart, silentRestart, getPaginatedTasks, timeTrackerStore, order };
}

const told = (instance: any) => instance._toastrNotifier.warn.mock.calls.map(([message]: [string]) => message);

describe('GARD: 15 minutes away: the timer switches to the task "Przerwa" (onIdleBreak)', () => {
	beforeEach(() => {
		localStorage.clear();
		jest.useFakeTimers();
		jest.setSystemTime(new Date('2026-12-14T10:15:00.000Z'));
	});
	afterEach(() => jest.useRealTimers());

	const away = async (instance: any, since = SINCE) => {
		const done = instance['onIdleBreak'](since);
		await jest.runAllTimersAsync();
		await done;
	};

	it('switches project and task together, without stopping, counted from the last moment at the computer', async () => {
		const { instance, state, silentRestart, toggleStart, getPaginatedTasks, timeTrackerStore } = tracker();

		await away(instance);

		expect(getPaginatedTasks.mock.calls[0][0]).toMatchObject({ employeeId: 'emp-1', searchTerm: 'Przerwa' });
		expect(state.form).toMatchObject({ projectId: 'pInternal', taskId: 'tBreak', note: '', clientId: '' });
		expect(silentRestart).toHaveBeenCalledWith({ at: new Date(SINCE) });
		expect(toggleStart).not.toHaveBeenCalled(); // never stopped
		expect(state.running).toBe(true);
		expect(timeTrackerStore.getValue().ignition.state).toBe(IgnitionState.STARTED);
		expect(told(instance)).toEqual([]); // nobody is there to read it
	});

	it('back at the computer: nothing switches back, the employee is told since when the break counts', async () => {
		const { instance, state, silentRestart, toggleStart } = tracker();
		await away(instance);
		silentRestart.mockClear();

		instance['onIdleReturn']();

		expect(state.form.taskId).toBe('tBreak');
		expect(silentRestart).not.toHaveBeenCalled();
		expect(toggleStart).not.toHaveBeenCalled();
		const time = moment(SINCE).format('HH:mm');
		expect(told(instance)).toEqual([`TIMER_TRACKER.TOASTR.BREAK_COUNTED:${time}`]);
		expect(instance.electronService.ipcRenderer.send).toHaveBeenCalledWith(
			'notify',
			expect.objectContaining({ message: `TIMER_TRACKER.TOASTR.BREAK_COUNTED:${time}` })
		);

		instance['onIdleReturn'](); // said once
		expect(told(instance)).toHaveLength(1);
	});

	it('no task "Przerwa": the timer counts on with the current task, and the employee is told to add one', async () => {
		const { instance, state, silentRestart, toggleStart } = tracker({
			tasks: [{ id: 't9', title: 'Scrum + przerwa', projectId: 'pWork' }]
		});

		await away(instance);

		expect(state.form).toEqual(WORK);
		expect(silentRestart).not.toHaveBeenCalled();
		expect(toggleStart).not.toHaveBeenCalled();
		expect(state.running).toBe(true);

		instance['onIdleReturn']();
		expect(told(instance)).toEqual(['TIMER_TRACKER.TOASTR.BREAK_TASK_MISSING']);
	});

	it('a closed task "Przerwa" is not a break task', async () => {
		const { instance, silentRestart } = tracker({ tasks: [{ ...BREAK, status: 'done' }] });
		await away(instance);
		expect(silentRestart).not.toHaveBeenCalled();
	});

	it('already on the break (the employee switched, or an earlier absence did): nothing is done again', async () => {
		const { instance, state, silentRestart } = tracker();
		state.form = { ...WORK, projectId: 'pInternal', taskId: 'tBreak' };

		await away(instance);

		expect(silentRestart).not.toHaveBeenCalled();
		instance['onIdleReturn']();
		expect(told(instance)).toEqual([]);
	});

	it('a stopped timer and a timer mirrored from another device are left alone', async () => {
		const stopped = tracker();
		stopped.state.running = false;
		await away(stopped.instance);
		expect(stopped.getPaginatedTasks).not.toHaveBeenCalled();

		const mirrored = tracker();
		mirrored.state.remote = true;
		await away(mirrored.instance);
		expect(mirrored.silentRestart).not.toHaveBeenCalled();
		expect(mirrored.state.form).toEqual(WORK);
	});

	it('the break task found is noted, for a switch without a connection', async () => {
		const { instance } = tracker();
		await instance['findBreakTask']();
		expect(recallBreakTask('emp-1')).toEqual({ id: 'tBreak', projectId: 'pInternal' });
	});

	it('offline: the timer is stopped and started again with the break task noted earlier, nothing is asked of the server', async () => {
		rememberBreakTask('emp-1', { id: 'tBreak', projectId: 'pInternal' });
		const { instance, state, silentRestart, getPaginatedTasks, toggleStart, order } = tracker({ offline: true });

		await away(instance);

		expect(getPaginatedTasks).not.toHaveBeenCalled();
		expect(silentRestart).not.toHaveBeenCalled();
		// the stop is the stop of the work, the start is the start of the break (uploaded later, like any offline time)
		expect(order).toEqual(['stop:tWork', 'start:tBreak']);
		expect(toggleStart).toHaveBeenNthCalledWith(1, false, true);
		expect(toggleStart).toHaveBeenNthCalledWith(2, true, true, false, true);
		expect(state.form).toMatchObject({ projectId: 'pInternal', taskId: 'tBreak' });
		expect(state.running).toBe(true);

		instance['onIdleReturn']();
		expect(told(instance)).toEqual([`TIMER_TRACKER.TOASTR.BREAK_COUNTED:${moment('2026-12-14T10:15:00.000Z').format('HH:mm')}`]);
	});

	it('offline and no break task noted: the timer counts on with the current task', async () => {
		const { instance, state, toggleStart } = tracker({ offline: true });
		await away(instance);
		expect(toggleStart).not.toHaveBeenCalled();
		expect(state.form).toEqual(WORK);
	});

	it('the change did not reach the server (nothing stopped there): stop and start the regular way', async () => {
		const { instance, state, silentRestart, order } = tracker();
		silentRestart.mockRejectedValueOnce(new Error('Http failure response'));

		await away(instance);

		expect(order).toEqual(['stop:tWork', 'start:tBreak']);
		expect(state.running).toBe(true);
	});

	it('the server stopped the work but did not start the break: stopped here with nothing sent, started with the break', async () => {
		const { instance, silentRestart, toggleStart, order } = tracker();
		silentRestart.mockRejectedValueOnce(Object.assign(new Error('start failed'), { timerStoppedOnServer: true }));

		await away(instance);

		expect(toggleStart).toHaveBeenNthCalledWith(1, false, false);
		expect(order).toEqual(['stop:tBreak', 'start:tBreak']);
	});

	it('the timer could not be started again: the employee is told that it is stopped', async () => {
		const { instance, state } = tracker({ offline: true });
		rememberBreakTask('emp-1', { id: 'tBreak', projectId: 'pInternal' });
		instance.toggleStart = jest.fn(async (val: boolean) => {
			if (!val) state.running = false; // the start is refused
		});

		await away(instance);

		expect(told(instance)).toEqual(['TIMER_TRACKER.TOASTR.CHANGE_FAILED_STOPPED']);
	});

	it('what the organization requires stays: the note and the client are kept, a break task without a project is not used', async () => {
		const required = tracker({ organization: { requireDescription: true, requireClient: true } });
		await away(required.instance);
		expect(required.state.form).toMatchObject({ taskId: 'tBreak', note: 'prognoza', clientId: 'c1' });

		const noProject = tracker({ tasks: [{ ...BREAK, projectId: null }], organization: { requireProject: true } });
		await away(noProject.instance);
		expect(noProject.silentRestart).not.toHaveBeenCalled();
		expect(noProject.state.form).toEqual(WORK);
	});
});
