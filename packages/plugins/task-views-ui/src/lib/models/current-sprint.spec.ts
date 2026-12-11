import { ITask } from '@gauzy/contracts';
import { currentSprint, datedSprints, withOrganizationStatus } from './current-sprint';

// The organization's sprints on 11 Dec 2026: a test fortnight overlaps the week's sprint.
const SPRINTS = [
	{ id: 's1', name: 'Sprint 1', startDate: '2026-11-23T23:00:00.000Z', endDate: '2026-12-07T22:59:59.000Z' },
	{ id: 's2', name: 'Sprint 2', startDate: '2026-12-07T23:00:00.000Z', endDate: '2026-12-21T22:59:59.000Z' },
	{ id: 's50', name: 'Sprint 50', startDate: '2026-12-06T23:00:00.000Z', endDate: '2026-12-11T22:59:59.000Z' },
	{ id: 's51', name: 'Sprint 51', startDate: '2026-12-13T23:00:00.000Z', endDate: '2026-12-18T22:59:59.000Z' },
	{ id: 'x', name: 'No dates', startDate: null, endDate: null }
];
const at = (iso: string) => new Date(iso).getTime();

describe('currentSprint', () => {
	it('takes the shortest of the sprints running now, whatever their status', () => {
		expect(currentSprint(SPRINTS, at('2026-12-11T10:00:00Z'))?.id).toBe('s50');
	});

	it('takes the next sprint between two (a weekend)', () => {
		expect(currentSprint(SPRINTS.filter((s) => s.id !== 's2'), at('2026-12-12T10:00:00Z'))?.id).toBe('s51');
	});

	it('keeps the last sprint after the last one ended, and none without dated sprints', () => {
		expect(currentSprint(SPRINTS, at('2027-01-10T10:00:00Z'))?.id).toBe('s51');
		expect(currentSprint([SPRINTS[4]], at('2026-12-11T10:00:00Z'))).toBeNull();
	});

	it('lists the dated sprints earliest first', () => {
		expect(datedSprints(SPRINTS).map((s) => s.id)).toEqual(['s1', 's50', 's2', 's51']);
	});
});

describe('withOrganizationStatus', () => {
	const statuses = [
		{ id: 'o', label: 'Open', value: 'open' },
		{ id: 'c', label: 'Completed', value: 'completed' }
	];
	const task = (status: string, taskStatusId?: string) => ({ id: 't', status, taskStatusId }) as unknown as ITask;

	it("files a status named in another case, and Hubstaff's Active as open", () => {
		expect(withOrganizationStatus(task('Completed'), statuses).status).toBe('completed');
		expect(withOrganizationStatus(task('Active'), statuses).status).toBe('open');
	});

	it('leaves a task with a status record, or an unknown status, as it is', () => {
		expect(withOrganizationStatus(task('Completed', 'c'), statuses).status).toBe('Completed');
		expect(withOrganizationStatus(task('Weird'), statuses).status).toBe('Weird');
	});
});
