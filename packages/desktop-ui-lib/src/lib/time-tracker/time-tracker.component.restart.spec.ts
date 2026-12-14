/**
 * GARD: `silentRestart()` is what "Apply" in the change dialog runs while the timer is counting: stop the running
 * time log, start a new one with the new client / project / team / task. The timer on the screen never stops.
 */
import { IgnitionState } from './+state/time-tracker.store';
import { isTaskOfProject } from '../shared/features/task-selector/task-of-project';
import { TimeTrackerComponent } from './time-tracker.component';

interface Selection {
	projectId?: string;
	taskId?: string;
	/** the project of the task selected; `undefined`: the same as `projectId` */
	taskProjectId?: string;
	note?: string;
}

function component(ipc: Record<string, unknown>, api: { stop: jest.Mock; start: jest.Mock }, selection: Selection) {
	const invoke = jest.fn(async (channel: string) => ipc[channel]);
	const instance = Object.create(TimeTrackerComponent.prototype);
	Object.assign(instance, {
		electronService: { ipcRenderer: { invoke, send: jest.fn() } },
		timeTrackerService: { toggleApiStop: api.stop, toggleApiStart: api.start, updateTask: jest.fn() },
		noteService: { note: selection.note ?? null },
		taskSelectorService: { selectedId: selection.taskId ?? null },
		projectSelectorService: { selectedId: selection.projectId ?? null },
		timeTrackerFormService: {
			whenSelectionKnown: async () => undefined,
			isTaskOfProject: isTaskOfProject(
				selection.taskId ? { projectId: selection.taskProjectId ?? selection.projectId ?? null } : null,
				selection.projectId
			)
		},
		teamSelectorService: { selectedId: null },
		clientSelectorService: { selectedId: null },
		_store: { organizationId: 'org-of-the-timer', tenantId: 'tenant-of-the-timer' },
		getTodayTime: jest.fn(async () => undefined),
		updateOrganizationTeamEmployee: jest.fn(async () => undefined)
	});
	Object.defineProperty(instance, 'start', { get: () => true });
	return { instance, invoke };
}

const TIMER = { id: 7, taskId: 'task-old', startedAt: new Date('2026-12-11T08:00:00Z'), description: '' };
const INTERVAL = { organizationId: 'o', tenantId: 't', projectId: 'pA' };

describe('GARD: TimeTrackerComponent.silentRestart (Apply in the change dialog)', () => {
	beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => undefined));
	afterEach(() => jest.restoreAllMocks());

	it('works on a computer with no synced time slot yet (new install, first 10 minutes)', async () => {
		const api = { stop: jest.fn(async (_payload: any) => ({ id: 'log-1' })), start: jest.fn(async (_payload: any) => ({ id: 'log-2' })) };
		// LAST_SYNCED_INTERVAL -> interval.dao `.first()` -> undefined when the table has no synced row
		const { instance } = component({ CURRENT_TIMER: TIMER, LAST_SYNCED_INTERVAL: undefined }, api, {
			projectId: 'pB'
		});

		const { current, previous } = await instance['silentRestart']();

		expect(previous).toEqual({ id: 'log-1' });
		expect(current).toEqual({ id: 'log-2' });
		expect(api.stop.mock.calls[0][0]).toMatchObject({
			organizationId: 'org-of-the-timer',
			tenantId: 'tenant-of-the-timer',
			taskId: 'task-old'
		});
		expect(api.start.mock.calls[0][0]).toMatchObject({ organizationId: 'org-of-the-timer', projectId: 'pB' });
	});

	it('never changes the status of the task (it used to set "in-progress" and reopen closed tasks)', async () => {
		const api = { stop: jest.fn(async (_payload: any) => ({ id: 'log-1' })), start: jest.fn(async (_payload: any) => ({ id: 'log-2' })) };
		const { instance } = component({ CURRENT_TIMER: TIMER, LAST_SYNCED_INTERVAL: INTERVAL }, api, {
			projectId: 'pB',
			taskId: 'task-b'
		});

		await instance['silentRestart']();

		expect(instance.timeTrackerService.updateTask).not.toHaveBeenCalled();
		expect((TimeTrackerComponent.prototype as any).updateTaskStatus).toBeUndefined();
	});

	it('the stop of the old log names what the timer ran with, not what an older time slot had', async () => {
		const api = { stop: jest.fn(async (_payload: any) => ({ id: 'log-1' })), start: jest.fn(async (_payload: any) => ({ id: 'log-2' })) };
		const { instance } = component(
			{
				CURRENT_TIMER: { ...TIMER, projectId: 'project-of-the-running-timer' },
				LAST_SYNCED_INTERVAL: { ...INTERVAL, projectId: 'project-of-an-older-slot' }
			},
			api,
			{ projectId: 'pB', taskId: 'task-b' }
		);

		await instance['silentRestart']();

		expect(api.stop.mock.calls[0][0]).toMatchObject({ projectId: 'project-of-the-running-timer', taskId: 'task-old' });
		expect(api.start.mock.calls[0][0]).toMatchObject({ projectId: 'pB', taskId: 'task-b' });
	});

	it('a project and a task of two different projects are refused before anything is sent', async () => {
		const api = { stop: jest.fn(async (_payload: any) => ({ id: 'log-1' })), start: jest.fn(async (_payload: any) => ({ id: 'log-2' })) };
		const { instance } = component({ CURRENT_TIMER: TIMER, LAST_SYNCED_INTERVAL: INTERVAL }, api, {
			projectId: 'pB',
			taskId: 'task-a',
			taskProjectId: 'pA'
		});

		const failure = await instance['silentRestart']().catch((error: unknown) => error);

		expect(failure).toBeInstanceOf(Error);
		expect((failure as any).timerStoppedOnServer).toBeUndefined();
		expect(api.stop).not.toHaveBeenCalled();
		expect(api.start).not.toHaveBeenCalled();
	});

	it('a start that fails once is tried again: the old log is stopped already', async () => {
		const start = jest
			.fn()
			.mockRejectedValueOnce(new Error('timeout'))
			.mockResolvedValueOnce({ id: 'log-2' });
		const api = { stop: jest.fn(async () => ({ id: 'log-1' })), start };
		const { instance, invoke } = component({ CURRENT_TIMER: TIMER, LAST_SYNCED_INTERVAL: INTERVAL }, api, {
			projectId: 'pB',
			taskId: 'task-b'
		});

		const { current } = await instance['silentRestart']();

		expect(current).toEqual({ id: 'log-2' });
		expect(api.stop).toHaveBeenCalledTimes(1);
		expect(start).toHaveBeenCalledTimes(2);
		expect(invoke).toHaveBeenCalledWith('UPDATE_SELECTOR', expect.objectContaining({ projectId: 'pB' }));
	});

	it('a start that keeps failing after the stop is reported as "stopped on the server"', async () => {
		const api = {
			stop: jest.fn(async () => ({ id: 'log-1' })),
			start: jest.fn(async () => {
				throw new Error('timeout');
			})
		};
		const { instance, invoke } = component({ CURRENT_TIMER: TIMER, LAST_SYNCED_INTERVAL: INTERVAL }, api, {
			projectId: 'pB',
			taskId: 'task-b'
		});

		const failure = await instance['silentRestart']().catch((error: unknown) => error);

		expect((failure as Error).message).toBe('timeout');
		expect((failure as any).timerStoppedOnServer).toBe(true);
		expect(api.stop).toHaveBeenCalledTimes(1);
		expect(api.start).toHaveBeenCalledTimes(2);
		expect(invoke).not.toHaveBeenCalledWith('UPDATE_SELECTOR', expect.anything());
	});

	it('a stop that fails leaves the server as it was (not "stopped on the server")', async () => {
		const api = {
			stop: jest.fn(async () => {
				throw new Error('offline');
			}),
			start: jest.fn(async () => ({ id: 'log-2' }))
		};
		const { instance } = component({ CURRENT_TIMER: TIMER, LAST_SYNCED_INTERVAL: INTERVAL }, api, {
			projectId: 'pB'
		});

		const failure = await instance['silentRestart']().catch((error: unknown) => error);

		expect((failure as any).timerStoppedOnServer).toBeUndefined();
		expect(api.start).not.toHaveBeenCalled();
	});

	it('a failure after the new log runs (refreshing this computer) does not undo the change', async () => {
		const api = { stop: jest.fn(async (_payload: any) => ({ id: 'log-1' })), start: jest.fn(async (_payload: any) => ({ id: 'log-2' })) };
		const { instance } = component({ CURRENT_TIMER: TIMER, LAST_SYNCED_INTERVAL: INTERVAL }, api, {
			projectId: 'pB'
		});
		instance.getTodayTime = jest.fn(async () => {
			throw new Error('statistics unavailable');
		});
		jest.spyOn(console, 'error').mockImplementation(() => undefined);

		await expect(instance['silentRestart']()).resolves.toMatchObject({ current: { id: 'log-2' } });
	});
});

describe('GARD: TimeTrackerComponent.onRestartFailed (the change dialog stays usable)', () => {
	function failed(error: unknown) {
		const instance = Object.create(TimeTrackerComponent.prototype);
		const setState = jest.fn();
		const ignition = jest.fn();
		const toast = jest.fn();
		Object.assign(instance, {
			isProcessingEnabled: true,
			timeTrackerFormService: { setState },
			timeTrackerStore: { ignition },
			_loggerService: { error: jest.fn() },
			_auditLogService: { timerAuditLogInfo: jest.fn() },
			_toastrNotifier: { error: toast },
			_translateService: { instant: (key: string) => key }
		});
		const before = { clientId: '', projectId: 'pA', teamId: '', taskId: 'a1', note: '' };
		instance['onRestartFailed'](error, before);
		return { instance, setState, ignition, toast, before };
	}

	it('nothing was stopped: the selection goes back, the timer is "started" again, the dialog can be applied again', () => {
		const { instance, setState, ignition, toast, before } = failed(new Error('refused'));

		expect(setState).toHaveBeenCalledWith(before);
		expect(ignition).toHaveBeenCalledWith({ state: IgnitionState.STARTED });
		expect(instance.isProcessingEnabled).toBe(false);
		expect(toast).toHaveBeenCalledWith('TIMER_TRACKER.TOASTR.CHANGE_FAILED');
	});

	// (the old log stopped and the new one not started: see time-tracker.component.time-loss.spec.ts)
});
