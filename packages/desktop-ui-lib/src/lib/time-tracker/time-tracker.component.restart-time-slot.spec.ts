/**
 * GARD (14.12.2026, czas-api.biurogard.com): time that "vanished" after a change of the task while the timer ran.
 *
 * Start "Test Timer A" 11:18:57 → "Test Timer B" 11:20:15 → "Przerwa" 11:22:13 → "Test Timer A" 11:22:59 → stop.
 * The server kept all four time logs, and listed two: B and "Przerwa" were in no list and no report.
 *
 * Two rules of the server make that (packages/core, time-tracking):
 *  - a time slot is filed under the NEWEST time log of the employee (time-slot/commands/handlers/
 *    create-time-slot.handler.ts: `ORDER BY createdAt DESC LIMIT 1`; the `timeLogId` of the request is not read
 *    when such a log exists);
 *  - a list or a report shows a time log only when a time slot is filed under it (time-log/time-log.service.ts,
 *    `requireTimeSlot`).
 * The timer sent a slot at the start, every ten minutes and at the stop, and none at a change. A log between two
 * changes, with no ten-minute tick inside, was left without a slot.
 *
 * The server below follows those two rules; the component is the real `silentRestart`, `createTimeSlot` and
 * `buildParamActivity`.
 */
import { TimeTrackerComponent } from './time-tracker.component';

interface ServerLog {
	id: string;
	taskId: string;
	startedAt: Date;
	stoppedAt: Date;
	timeSlots: string[];
}

function server() {
	const logs: ServerLog[] = [];
	const slots: { id: string; duration: number; timeLogId: string }[] = [];
	const order: string[] = [];
	return {
		logs,
		slots,
		order,
		toggleApiStart: jest.fn(async (payload: any) => {
			const log = {
				id: `log-${logs.length + 1}`,
				taskId: payload.taskId,
				startedAt: new Date(payload.startedAt),
				stoppedAt: new Date(payload.startedAt),
				timeSlots: []
			};
			logs.push(log);
			order.push(`start:${log.taskId}`);
			return { ...log };
		}),
		toggleApiStop: jest.fn(async (payload: any) => {
			const log = logs[logs.length - 1];
			log.stoppedAt = new Date(payload.stoppedAt);
			order.push(`stop:${log.taskId}`);
			return { ...log };
		}),
		// create-time-slot.handler.ts: the newest time log of the employee, whatever `timeLogId` says
		pushToTimeSlot: jest.fn(async (params: any) => {
			const newest = logs[logs.length - 1];
			const slot = { id: `slot-${slots.length + 1}`, duration: params.duration, timeLogId: newest?.id };
			slots.push(slot);
			newest?.timeSlots.push(slot.id);
			order.push(`slot:${newest?.taskId}`);
			return { id: slot.id, timeLogs: newest ? [{ ...newest }] : [] };
		}),
		// time-log.service.ts `requireTimeSlot`: what GET /timesheet/time-log and the reports answer
		listed: () => logs.filter((log) => log.timeSlots.length > 0).map((log) => log.taskId)
	};
}

function timer(api: ReturnType<typeof server>, options: { remote?: boolean; collect?: () => unknown } = {}) {
	const selection = { projectId: 'p195', taskId: 'task-a' };
	/** the main process: since when the next time slot counts (`TimerHandler.timeSlotStart`) */
	const main = { timeSlotStart: new Date(), running: { id: 1, taskId: 'task-a', projectId: 'p195', startedAt: new Date() } };
	const collect =
		options.collect ??
		(() => {
			const now = new Date();
			return {
				employeeId: 'emp-biuro',
				projectId: main.running.projectId,
				timerId: 1,
				// what the main process still holds: the id of the FIRST log of the run (seen in the log of 14.12)
				timeLogId: 'log-1',
				startedAt: now,
				duration: Math.round((now.getTime() - main.timeSlotStart.getTime()) / 1000),
				keyboard: 1,
				mouse: 1,
				system: 2,
				activities: []
			};
		});
	const invoke = jest.fn(async (channel: string, args?: any) => {
		switch (channel) {
			case 'CURRENT_TIMER':
				return { ...main.running };
			case 'LAST_SYNCED_INTERVAL':
				return { organizationId: 'org-gard', tenantId: 'tenant-gard', projectId: 'p195' };
			case 'COLLECT_ACTIVITIES':
				return collect();
			case 'UPDATE_SELECTOR':
				// desktop-ipc.ts `UPDATE_SELECTOR`
				main.timeSlotStart = new Date(args.timeSlotStartedAt ?? args.startedAt);
				main.running = { ...main.running, taskId: args.taskId, projectId: args.projectId, startedAt: args.startedAt };
				return undefined;
			default:
				return undefined;
		}
	});
	const send = jest.fn();
	const instance = Object.create(TimeTrackerComponent.prototype);
	Object.assign(instance, {
		electronService: { ipcRenderer: { invoke, send } },
		timeTrackerService: api,
		noteService: { note: '' },
		taskSelectorService: {},
		projectSelectorService: {},
		teamSelectorService: { selectedId: null },
		clientSelectorService: { selectedId: null },
		timeTrackerFormService: { whenSelectionKnown: async () => undefined, isTaskOfProject: true },
		_store: { organizationId: 'org-gard', tenantId: 'tenant-gard', user: { employee: { id: 'emp-biuro' } } },
		_loggerService: { info: jest.fn(), error: jest.fn() },
		_auditLogService: { timeSlotLogInfo: jest.fn(), timeSlotLogError: jest.fn() },
		getTodayTime: jest.fn(async () => undefined),
		updateOrganizationTeamEmployee: jest.fn(async () => undefined)
	});
	Object.defineProperty(instance.taskSelectorService, 'selectedId', { get: () => selection.taskId });
	Object.defineProperty(instance.projectSelectorService, 'selectedId', { get: () => selection.projectId });
	Object.defineProperty(instance, 'start', { get: () => true });
	Object.defineProperty(instance, 'isRemoteTimer', { get: () => !!options.remote });

	/** "Apply" in the change dialog, or the switch to the break (`at`: in the past) */
	const changeTo = async (taskId: string, at?: Date) => {
		selection.taskId = taskId;
		return await instance['silentRestart'](at ? { at } : undefined);
	};
	/** the start of the run and its first time slot (`startTimer`), as they reach the server */
	const startRun = async () => {
		await api.toggleApiStart({ taskId: selection.taskId, startedAt: new Date() });
		main.timeSlotStart = new Date();
		main.running.startedAt = new Date();
		await instance.createTimeSlot(collect());
	};
	/** the stop of the run: its last time slot, then the stop (`stopTimer`) */
	const stopRun = async () => {
		await instance.createTimeSlot(collect());
		await api.toggleApiStop({ stoppedAt: new Date() });
	};
	return { instance, invoke, send, main, changeTo, startRun, stopRun };
}

const at = (time: string) => new Date(`2026-12-14T${time}Z`);

describe('GARD: a change of the running timer leaves no time log without a time slot', () => {
	beforeEach(() => {
		jest.useFakeTimers();
		jest.spyOn(console, 'log').mockImplementation(() => undefined);
	});
	afterEach(() => {
		jest.useRealTimers();
		jest.restoreAllMocks();
	});

	it('the run of 14.12 (A → B → Przerwa → A within ten minutes): every time log is listed', async () => {
		const api = server();
		const { changeTo, startRun, stopRun } = timer(api);

		jest.setSystemTime(at('10:18:57'));
		await startRun();
		jest.setSystemTime(at('10:20:15'));
		await changeTo('task-b');
		jest.setSystemTime(at('10:22:13'));
		await changeTo('task-przerwa');
		jest.setSystemTime(at('10:22:59'));
		await changeTo('task-a');
		jest.setSystemTime(at('10:25:58'));
		await stopRun();

		expect(api.logs.map((log) => log.taskId)).toEqual(['task-a', 'task-b', 'task-przerwa', 'task-a']);
		// Before the fix: ['task-a', 'task-a'] (B and "Przerwa" were on the server and in no list)
		expect(api.listed()).toEqual(['task-a', 'task-b', 'task-przerwa', 'task-a']);
		expect(api.logs.every((log) => log.timeSlots.length > 0)).toBe(true);
	});

	it('the slot is sent before the old log is stopped and the new one started (the server files it under the newest log)', async () => {
		const api = server();
		const { changeTo, startRun } = timer(api);
		jest.setSystemTime(at('10:18:57'));
		await startRun();
		api.order.length = 0;

		jest.setSystemTime(at('10:20:15'));
		await changeTo('task-b');

		expect(api.order).toEqual(['slot:task-a', 'stop:task-a', 'start:task-b']);
	});

	it('the activity up to the change is sent with the ending log, and the next slot counts from the change', async () => {
		const api = server();
		const { changeTo, startRun, stopRun, main } = timer(api);
		jest.setSystemTime(at('10:18:57'));
		await startRun();

		jest.setSystemTime(at('10:20:15'));
		await changeTo('task-b');
		expect(api.slots[1]).toMatchObject({ timeLogId: 'log-1', duration: 78 }); // 10:18:57 → 10:20:15
		expect(main.timeSlotStart).toEqual(at('10:20:15'));

		jest.setSystemTime(at('10:22:13'));
		await stopRun();
		expect(api.slots[2]).toMatchObject({ timeLogId: 'log-2', duration: 118 }); // 10:20:15 → 10:22:13
		// every second of the run is in one slot, and in one only
		expect(api.slots.reduce((sum, slot) => sum + slot.duration, 0)).toBe(78 + 118);
	});

	it('the break counted from the past: the minutes up to now are not sent twice', async () => {
		const api = server();
		const { changeTo, startRun, stopRun, main } = timer(api);
		jest.setSystemTime(at('10:00:00'));
		await startRun();

		// 15 minutes away, noticed at 10:25: the break counts from 10:10
		jest.setSystemTime(at('10:25:00'));
		await changeTo('task-przerwa', at('10:10:00'));

		expect(api.logs[0].stoppedAt).toEqual(at('10:10:00'));
		expect(api.logs[1].startedAt).toEqual(at('10:10:00'));
		expect(api.slots[1]).toMatchObject({ timeLogId: 'log-1', duration: 1500 }); // 10:00 → 10:25
		expect(main.timeSlotStart).toEqual(at('10:25:00'));

		jest.setSystemTime(at('10:30:00'));
		await stopRun();
		expect(api.slots[2]).toMatchObject({ timeLogId: 'log-2', duration: 300 }); // 10:25 → 10:30, not from 10:10
		expect(api.listed()).toEqual(['task-a', 'task-przerwa']);
	});

	it('a slot the server refuses does not stop the change, and is kept for a later try', async () => {
		const api = server();
		const { changeTo, startRun, send } = timer(api);
		jest.setSystemTime(at('10:18:57'));
		await startRun();
		api.pushToTimeSlot.mockRejectedValueOnce(new Error('502'));

		jest.setSystemTime(at('10:20:15'));
		const { current, previous } = await changeTo('task-b');

		expect(previous).toMatchObject({ taskId: 'task-a' });
		expect(current).toMatchObject({ taskId: 'task-b' });
		expect(send).toHaveBeenCalledWith(
			'failed_synced_timeslot',
			expect.objectContaining({ params: expect.objectContaining({ duration: 78, b64Imgs: [] }) })
		);
	});

	it('nothing collected (the main process answers nothing), or a failure there: the change goes on as before', async () => {
		const api = server();
		const nothing = timer(api, { collect: () => null });
		await api.toggleApiStart({ taskId: 'task-a', startedAt: new Date() });
		await expect(nothing.changeTo('task-b')).resolves.toMatchObject({ current: { taskId: 'task-b' } });
		expect(api.pushToTimeSlot).not.toHaveBeenCalled();

		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		const failing = timer(api, {
			collect: () => {
				throw new Error('HANDLE ACTIVITIES');
			}
		});
		await expect(failing.changeTo('task-a')).resolves.toMatchObject({ current: { taskId: 'task-a' } });
		expect(api.pushToTimeSlot).not.toHaveBeenCalled();
	});

	it('a timer started from another device sends no slot from this computer', async () => {
		const api = server();
		const { changeTo, invoke } = timer(api, { remote: true });
		await api.toggleApiStart({ taskId: 'task-a', startedAt: new Date() });

		await changeTo('task-b');

		expect(invoke).not.toHaveBeenCalledWith('COLLECT_ACTIVITIES', expect.anything());
		expect(api.pushToTimeSlot).not.toHaveBeenCalled();
	});
});
