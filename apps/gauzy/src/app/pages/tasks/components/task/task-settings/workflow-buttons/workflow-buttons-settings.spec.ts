import { isComplete } from './workflow-buttons-settings.component';

describe('workflow buttons settings', () => {
	it('saves a button with a label and two different statuses', () => {
		const draft = { fromStatusId: 'a', label: 'Do przeglądu', toStatusId: 'b', assigneeIds: [], replaceAssignees: true };
		expect(isComplete(draft)).toBe(true);
		expect(isComplete({ ...draft, label: ' ' })).toBe(false);
		expect(isComplete({ ...draft, toStatusId: 'a' })).toBe(false);
		expect(isComplete({ ...draft, fromStatusId: '' })).toBe(false);
	});
});
