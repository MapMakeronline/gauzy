import { Subject } from 'rxjs';
import { closeTaskDetails, trackTaskDetail } from './open-task-details';

/** GARD: after "Switch" from the task table the task details stayed open over the timer. */
describe('GARD: open task detail windows', () => {
	const dialog = () => {
		const onClose = new Subject<void>();
		const ref = { onClose, close: jest.fn(() => onClose.complete()) };
		return ref;
	};

	it('closes every detail window still open, once', () => {
		const first = trackTaskDetail(dialog());
		const second = trackTaskDetail(dialog());

		closeTaskDetails();
		closeTaskDetails();

		expect(first.close).toHaveBeenCalledTimes(1);
		expect(second.close).toHaveBeenCalledTimes(1);
	});

	it('forgets a window the user closed', () => {
		const closedByUser = trackTaskDetail(dialog());
		closedByUser.onClose.complete();

		closeTaskDetails();

		expect(closedByUser.close).not.toHaveBeenCalled();
	});
});
