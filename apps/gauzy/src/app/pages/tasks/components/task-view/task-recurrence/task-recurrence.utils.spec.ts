import { TaskRecurrenceFrequencyEnum } from '@gauzy/contracts';
import { formOf } from './task-recurrence.component';

describe('task recurrence form', () => {
	it('starts empty for a task that does not repeat', () => {
		expect(formOf(null)).toEqual({ frequency: 'none', interval: 1, weekday: null, monthDay: null, endsOn: '' });
	});

	it('shows a saved rule', () => {
		const form = formOf({
			taskId: 't1',
			frequency: TaskRecurrenceFrequencyEnum.WEEKLY,
			interval: 2,
			weekday: 1,
			occurrences: 3,
			endsOn: new Date('2027-03-31T12:00:00Z')
		} as any);
		expect(form).toEqual({ frequency: 'weekly', interval: 2, weekday: 1, monthDay: null, endsOn: '2027-03-31' });
	});
});
