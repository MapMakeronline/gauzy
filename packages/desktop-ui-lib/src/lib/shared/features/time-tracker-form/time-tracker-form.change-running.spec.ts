/**
 * GARD: the employee changes the task WITHOUT stopping the timer. While the timer runs the fields are locked; a
 * click on any of them opens the change dialog (as the pencil does) instead of only showing "stop the timer before
 * changing the task". `TimeTrackerComponent` opens the dialog once `isEditing` is set.
 */
import { firstValueFrom } from 'rxjs';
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
