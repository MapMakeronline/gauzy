import { isWithoutSprint, sprintNameOf } from './task-sprint';

describe('GARD: the sprint of a task', () => {
	it('is the name of the sprint read with the task', () => {
		const task = { organizationSprintId: 's1', organizationSprint: { name: 'sprint 1 16-18.12' } };
		expect(sprintNameOf(task)).toBe('sprint 1 16-18.12');
		expect(isWithoutSprint(task)).toBe(false);
	});

	it('trims the name', () => {
		expect(sprintNameOf({ organizationSprint: { name: '  Sprint 51 ' } })).toBe('Sprint 51');
	});

	it.each([
		['no sprint', { organizationSprintId: null, organizationSprint: null }],
		['no sprint fields', {}],
		['an empty name', { organizationSprint: { name: '  ' } }]
	])('a task with %s is without a sprint', (_case, task) => {
		expect(sprintNameOf(task)).toBeNull();
		expect(isWithoutSprint(task)).toBe(true);
	});

	it('a task that names a sprint read without it is not said to be without one', () => {
		const task = { organizationSprintId: 's1' };
		expect(sprintNameOf(task)).toBeNull();
		expect(isWithoutSprint(task)).toBe(false);
	});

	it('no task: no name, and not "without a sprint"', () => {
		expect(sprintNameOf(null)).toBeNull();
		expect(sprintNameOf(undefined)).toBeNull();
		expect(isWithoutSprint(null)).toBe(false);
	});
});
