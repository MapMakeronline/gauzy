/**
 * GARD: the employee changes the task WITHOUT stopping the timer. While the timer runs the fields are locked; a
 * click on any of them opens the change dialog (as the pencil does) instead of only showing "stop the timer before
 * changing the task". `TimeTrackerComponent` opens the dialog once `isEditing` is set.
 */
import { firstValueFrom, of } from 'rxjs';
import { TimeTrackerQuery } from '../../../time-tracker/+state/time-tracker.query';
import { IgnitionState, TimerStartMode, TimeTrackerStore } from '../../../time-tracker/+state/time-tracker.store';
import { TimeTrackerFormComponent } from './time-tracker-form.component';

function form(state: IgnitionState, mode: TimerStartMode, { isOffline = false, isEditing = false } = {}) {
	const timeTrackerStore = new TimeTrackerStore();
	const timeTrackerQuery = new TimeTrackerQuery(timeTrackerStore);
	timeTrackerStore.update({ isEditing });
	timeTrackerStore.ignition({ state, mode });
	const component = new TimeTrackerFormComponent(timeTrackerQuery, null, timeTrackerStore, { isOffline } as any);
	const click = { preventDefault: jest.fn(), stopPropagation: jest.fn() } as unknown as Event;
	return { component, timeTrackerQuery, click };
}

describe('GARD: a click on a field of the running timer opens the change dialog', () => {
	it('timer running (started here): the click opens the dialog and is not passed on', async () => {
		const { component, timeTrackerQuery, click } = form(IgnitionState.STARTED, TimerStartMode.MANUAL);
		expect(await firstValueFrom(component.canChangeRunning$)).toBe(true);

		component.onFieldClick(click);

		expect(timeTrackerQuery.isEditing).toBe(true);
		expect(click.preventDefault).toHaveBeenCalled();
		// the dialog is open: the fields are no longer "click to change"
		expect(await firstValueFrom(component.canChangeRunning$)).toBe(false);
	});

	it('the pencil does the same', () => {
		const { component, timeTrackerQuery, click } = form(IgnitionState.STARTED, TimerStartMode.MANUAL);

		component.onChange(click);

		expect(timeTrackerQuery.isEditing).toBe(true);
	});

	it('timer stopped: the click is the field own (the list opens), no dialog', () => {
		const { component, timeTrackerQuery, click } = form(IgnitionState.STOPPED, TimerStartMode.STOP);

		component.onFieldClick(click);

		expect(timeTrackerQuery.isEditing).toBe(false);
		expect(click.preventDefault).not.toHaveBeenCalled();
		expect(click.stopPropagation).not.toHaveBeenCalled();
	});

	it.each([IgnitionState.STARTING, IgnitionState.STOPPING, IgnitionState.RESTARTING])(
		'while the timer is %s nothing opens',
		(state) => {
			const { component, timeTrackerQuery, click } = form(state, TimerStartMode.MANUAL);

			component.onFieldClick(click);

			expect(timeTrackerQuery.isEditing).toBe(false);
		}
	);

	it('a timer mirrored from the server (started elsewhere) is not changed from here', () => {
		const { component, timeTrackerQuery, click } = form(IgnitionState.STARTED, TimerStartMode.REMOTE);

		component.onFieldClick(click);

		expect(timeTrackerQuery.isEditing).toBe(false);
	});

	it('offline nothing opens (the change needs the server)', () => {
		const { component, timeTrackerQuery, click } = form(IgnitionState.STARTED, TimerStartMode.MANUAL, {
			isOffline: true
		});

		component.onFieldClick(click);

		expect(timeTrackerQuery.isEditing).toBe(false);
	});

	it('the fields stay locked for direct editing while the timer runs, and unlock in the dialog', async () => {
		const { component, timeTrackerQuery, click } = form(IgnitionState.STARTED, TimerStartMode.MANUAL);
		expect(await firstValueFrom(timeTrackerQuery.disabled$)).toBe(true);

		component.onFieldClick(click);

		expect(await firstValueFrom(timeTrackerQuery.disabled$)).toBe(false); // the dialog's selectors are enabled
	});
});

describe('GARD 0.2.1: the main window shows what the office uses', () => {
	function formOf(state: IgnitionState, mode: TimerStartMode, organization: Record<string, unknown> | null = null) {
		const timeTrackerStore = new TimeTrackerStore();
		const timeTrackerQuery = new TimeTrackerQuery(timeTrackerStore);
		timeTrackerStore.ignition({ state, mode });
		const store = { isOffline: false, selectedOrganization$: of(organization) } as any;
		return { component: new TimeTrackerFormComponent(timeTrackerQuery, null, timeTrackerStore, store), timeTrackerStore };
	}

	it('the button "Change task" is there while the timer started here runs', async () => {
		const { component } = formOf(IgnitionState.STARTED, TimerStartMode.MANUAL);
		expect(await firstValueFrom(component.isShowEdit$)).toBe(true);
	});

	it('the button stays while the change dialog is open (the window behind it does not jump)', async () => {
		const { component, timeTrackerStore } = formOf(IgnitionState.STARTED, TimerStartMode.MANUAL);
		timeTrackerStore.update({ isEditing: true });
		expect(await firstValueFrom(component.isShowEdit$)).toBe(true);
	});

	it('no button with the timer stopped, starting, or shown from another computer', async () => {
		for (const [state, mode] of [
			[IgnitionState.STOPPED, TimerStartMode.STOP],
			[IgnitionState.STARTING, TimerStartMode.MANUAL],
			[IgnitionState.STARTED, TimerStartMode.REMOTE]
		] as [IgnitionState, TimerStartMode][]) {
			const { component } = formOf(state, mode);
			expect(await firstValueFrom(component.isShowEdit$)).toBe(false);
		}
	});

	it('the button opens the change dialog', () => {
		const { component, timeTrackerStore } = formOf(IgnitionState.STARTED, TimerStartMode.MANUAL);
		component.onChange({ preventDefault: jest.fn() } as unknown as Event);
		expect(timeTrackerStore.getValue().isEditing).toBe(true);
	});

	it('the task field is always there, also for a timer shown from another computer', async () => {
		const { component, timeTrackerStore } = formOf(IgnitionState.STARTED, TimerStartMode.REMOTE);
		timeTrackerStore.update({ isExpanded: true });
		expect(await firstValueFrom(component.isShowTaskSelector$)).toBe(true);
	});

	it('no client and no description field for an organization that does not require them', async () => {
		for (const organization of [null, {}, { requireClient: false, requireDescription: false }]) {
			const { component } = formOf(IgnitionState.STOPPED, TimerStartMode.STOP, organization);
			expect(await firstValueFrom(component.isShowClientSelector$)).toBe(false);
			expect(await firstValueFrom(component.isShowNote$)).toBe(false);
		}
	});

	it('an organization that requires a client or a description keeps the field (the timer could not start)', async () => {
		const { component } = formOf(IgnitionState.STOPPED, TimerStartMode.STOP, {
			requireClient: true,
			requireDescription: true
		});
		expect(await firstValueFrom(component.isShowClientSelector$)).toBe(true);
		expect(await firstValueFrom(component.isShowNote$)).toBe(true);
	});
});
