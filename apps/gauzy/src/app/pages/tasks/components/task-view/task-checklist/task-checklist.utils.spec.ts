import { IEmployee } from '@gauzy/contracts';
import { assigneeName, checklistProgress } from './task-checklist.component';

describe('task checklist', () => {
	it('counts the items done and the share', () => {
		expect(checklistProgress([])).toEqual({ done: 0, total: 0, percent: 0 });
		expect(checklistProgress([{ isDone: true }, { isDone: false }, { isDone: true }])).toEqual({
			done: 2,
			total: 3,
			percent: 67
		});
	});

	it("names an item's person by their user's name, else first and last name", () => {
		expect(assigneeName({ user: { name: 'Anna Nowak' } } as IEmployee)).toBe('Anna Nowak');
		expect(assigneeName({ user: { firstName: 'Jan', lastName: 'Kowalski' } } as IEmployee)).toBe('Jan Kowalski');
		expect(assigneeName(null)).toBe('');
	});
});
