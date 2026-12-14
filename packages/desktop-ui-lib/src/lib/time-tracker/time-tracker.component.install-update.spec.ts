/**
 * GARD: "Install" in the update prompt. It used to work only while the settings window was open, and it signed the
 * employee out. Now the timer window stops a running timer the regular way and restarts into the installer.
 */
import { TimeTrackerComponent } from './time-tracker.component';

function component(state: { running: boolean; remote?: boolean; stopFails?: boolean }) {
	const order: string[] = [];
	const instance = Object.create(TimeTrackerComponent.prototype);
	Object.assign(instance, {
		electronService: { ipcRenderer: { send: jest.fn((channel: string) => order.push(channel)) } },
		_auditLogService: { timerAuditLogInfo: jest.fn() },
		_loggerService: { error: jest.fn() },
		stopTimer: jest.fn(async () => {
			order.push('stopTimer');
			if (state.stopFails) throw new Error('offline');
		}),
		logout: jest.fn()
	});
	Object.defineProperty(instance, 'start', { get: () => state.running });
	Object.defineProperty(instance, 'isRemoteTimer', { get: () => !!state.remote });
	return { instance, order };
}

describe('GARD: TimeTrackerComponent.installUpdate', () => {
	beforeEach(() => jest.useFakeTimers());
	afterEach(() => jest.useRealTimers());

	const install = async (instance: any) => {
		const done = instance['installUpdate']();
		await jest.runAllTimersAsync();
		await done;
	};

	it('restarts into the installer at once when no timer runs', async () => {
		const { instance, order } = component({ running: false });

		await install(instance);

		expect(instance.stopTimer).not.toHaveBeenCalled();
		expect(order).toEqual(['restart_and_update']);
	});

	it('stops a running timer first, on the server too, and only then restarts', async () => {
		const { instance, order } = component({ running: true });

		await install(instance);

		expect(instance.stopTimer).toHaveBeenCalledWith(true);
		expect(order).toEqual(['stopTimer', 'restart_and_update']);
	});

	it('stops a timer mirrored from another device only here', async () => {
		const { instance } = component({ running: true, remote: true });

		await install(instance);

		expect(instance.stopTimer).toHaveBeenCalledWith(false);
	});

	it('does not sign the employee out', async () => {
		const { instance } = component({ running: true });

		await install(instance);

		expect(instance.logout).not.toHaveBeenCalled();
	});

	it('still installs when the stop fails (the time stays in the local database)', async () => {
		const { instance, order } = component({ running: true, stopFails: true });

		await install(instance);

		expect(order).toEqual(['stopTimer', 'restart_and_update']);
	});
});
