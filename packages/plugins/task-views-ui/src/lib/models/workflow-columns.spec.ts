import { ITask } from '@gauzy/contracts';
import {
	fileInWorkflow,
	withOrganizationStatus,
	WORKFLOW_COLUMNS,
	workflowColumnOf,
	workflowMoveChanges
} from './workflow-columns';

const statuses = [
	{ id: 'o', label: 'Open', value: 'open' },
	{ id: 'p', label: 'In progress', value: 'in-progress' },
	{ id: 'ai', label: 'Do sprawdzenia AI', value: 'do-sprawdzenia-ai' },
	{ id: 'c', label: 'Completed', value: 'completed' },
	{ id: 'b', label: 'Blocked', value: 'blocked' }
];
const task = (status: string, extra: Partial<ITask> = {}) => ({ id: 't', status, ...extra }) as unknown as ITask;
const person = { id: 'e1' } as never;

describe('withOrganizationStatus', () => {
	it("files a status named in another case, and Hubstaff's Active as open", () => {
		expect(withOrganizationStatus(task('Completed'), statuses).status).toBe('completed');
		expect(withOrganizationStatus(task('Active'), statuses).status).toBe('open');
	});

	it('leaves a task with a status record, or an unknown status, as it is', () => {
		expect(withOrganizationStatus(task('Completed', { taskStatusId: 'c' } as never), statuses).status).toBe('Completed');
		expect(withOrganizationStatus(task('Weird'), statuses).status).toBe('Weird');
	});
});

describe('workflow columns of a status board', () => {
	it('shows the five steps, in order', () => {
		expect([...WORKFLOW_COLUMNS]).toEqual(['unassigned', 'assigned', 'in-progress', 'ai-review', 'completed']);
	});

	it('files every status under one step, and open tasks by whether anyone is on them', () => {
		expect(workflowColumnOf(task('open'), statuses)).toBe('unassigned');
		expect(workflowColumnOf(task('Active', { members: [person] }), statuses)).toBe('assigned');
		expect(workflowColumnOf(task('backlog'), statuses)).toBe('unassigned');
		expect(workflowColumnOf(task('blocked'), statuses)).toBe('in-progress');
		expect(workflowColumnOf(task('in-review'), statuses)).toBe('ai-review');
		expect(workflowColumnOf(task('Completed'), statuses)).toBe('completed');
		expect(workflowColumnOf(task('cancelled'), statuses)).toBe('completed');
	});

	it('files the tasks under the column key, in place of their status', () => {
		const [filed] = fileInWorkflow([task('in-progress', { taskStatusId: 'p' } as never)], statuses);
		expect(filed).toEqual(expect.objectContaining({ taskStatusId: 'in-progress', status: 'in-progress' }));
	});

	it("sets the column's status when a card is dropped in it", () => {
		// A status of the organization's own (not one of the platform's names) goes by its record alone.
		expect(workflowMoveChanges(task('open'), 'ai-review', statuses)).toEqual({ taskStatusId: 'ai' });
		expect(workflowMoveChanges(task('in-review'), 'completed', statuses)).toEqual(
			expect.objectContaining({ taskStatusId: 'c' })
		);
	});

	it('changes nothing between the two open columns, nor for a status the organization does not keep', () => {
		expect(workflowMoveChanges(task('open'), 'assigned', statuses)).toBeNull();
		expect(workflowMoveChanges(task('open'), 'nonsense', statuses)).toBeNull();
		expect(workflowMoveChanges(task('open'), 'in-progress', [statuses[0]])).toBeNull();
	});
});
