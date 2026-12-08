import { TaskStatusEnum } from '@gauzy/contracts';
import { isSafeDocumentUrl } from './task-overview.service';
import {
	isOverdue,
	isOverviewTaskDone,
	mondayOf,
	overviewKeyOf,
	personName,
	sortOverview,
	sumWorked,
	uniquePeople
} from './task-overview.utils';

describe('task overview', () => {
	it('sums the time logged ever and this week, a running timer up to now', () => {
		const weekStart = new Date('2026-12-07T00:00:00Z');
		const now = new Date('2026-12-08T12:00:00Z');
		const totals = sumWorked(
			[
				// Last week: counts in the total only.
				{ taskId: 'a', startedAt: '2026-12-03T09:00:00Z', stoppedAt: '2026-12-03T11:00:00Z' },
				// Across Monday midnight: one hour in the week.
				{ taskId: 'a', startedAt: '2026-12-06T23:00:00Z', stoppedAt: '2026-12-07T01:00:00Z' },
				// Running since 10:00: two hours so far.
				{ taskId: 'b', startedAt: '2026-12-08T10:00:00Z', stoppedAt: null, isRunning: true },
				// Broken or unassigned entries are skipped.
				{ taskId: 'b', startedAt: '2026-12-08T10:00:00Z', stoppedAt: '2026-12-08T09:00:00Z' },
				{ taskId: null, startedAt: '2026-12-08T08:00:00Z', stoppedAt: '2026-12-08T09:00:00Z' }
			],
			weekStart,
			now
		);
		expect(totals.get('a')).toEqual({ worked: 4 * 3600, workedThisWeek: 3600 });
		expect(totals.get('b')).toEqual({ worked: 2 * 3600, workedThisWeek: 2 * 3600 });
		expect(totals.size).toBe(2);
	});

	it('starts the week on Monday', () => {
		const monday = mondayOf(new Date(2026, 11, 13, 15, 0)); // Sunday 13.12
		expect([monday.getFullYear(), monday.getMonth(), monday.getDate(), monday.getHours()]).toEqual([2026, 11, 7, 0]);
		expect(mondayOf(new Date(2026, 11, 7, 8)).getDate()).toBe(7);
	});

	it('marks an open task past its due date as overdue, not a done one or one due today', () => {
		const now = new Date(2026, 11, 8, 12);
		expect(isOverdue(new Date(2026, 11, 5), false, now)).toBe(true);
		expect(isOverdue(new Date(2026, 11, 8, 9), false, now)).toBe(false);
		expect(isOverdue(new Date(2026, 11, 5), true, now)).toBe(false);
		expect(isOverdue(null, false, now)).toBe(false);
	});

	it('knows a done task, a key and a name', () => {
		expect(isOverviewTaskDone({ status: TaskStatusEnum.DONE })).toBe(true);
		expect(isOverviewTaskDone({ status: 'open', taskStatus: { isDone: true } })).toBe(true);
		expect(isOverviewTaskDone({ status: TaskStatusEnum.IN_PROGRESS })).toBe(false);
		expect(overviewKeyOf({ taskNumber: 'STR-41' })).toBe('STR-41');
		expect(overviewKeyOf({ prefix: 'STR', number: 41 })).toBe('STR-41');
		expect(overviewKeyOf({ number: 7 })).toBe('#7');
		expect(personName({ firstName: 'Anna', lastName: 'Kowalska' })).toBe('Anna Kowalska');
		expect(personName({ name: ' Ewa Dąbrowska ' })).toBe('Ewa Dąbrowska');
	});

	it('orders overdue first, then by due date, none last', () => {
		const row = (key: string, dueDate: string | null, isOverdue = false) => ({ key, dueDate, isOverdue }) as any;
		const sorted = sortOverview([
			row('C', null),
			row('B', '2026-12-20'),
			row('A', '2026-12-10'),
			row('Z', '2026-12-01', true)
		]);
		expect(sorted.map((r) => r.key)).toEqual(['Z', 'A', 'B', 'C']);
	});

	it('lists people once, by name', () => {
		expect(
			uniquePeople([
				{ id: '2', name: 'Zofia' },
				{ id: '1', name: 'Anna' },
				{ id: '2', name: 'Zofia' },
				{ id: '3', name: '' }
			])
		).toEqual([
			{ id: '1', name: 'Anna' },
			{ id: '2', name: 'Zofia' }
		]);
	});

	it('takes only web links for documents', () => {
		expect(isSafeDocumentUrl('https://chmura.biurogard.com/f/123')).toBe(true);
		expect(isSafeDocumentUrl('http://intranet/doc.pdf')).toBe(true);
		expect(isSafeDocumentUrl('javascript:alert(1)')).toBe(false);
		expect(isSafeDocumentUrl('data:text/html,hi')).toBe(false);
		expect(isSafeDocumentUrl('not a url')).toBe(false);
	});
});

describe('task overview: private projects', () => {
	it('leaves out the tasks of projects hidden from the caller', async () => {
		const { TaskOverviewService } = await import('./task-overview.service');
		const tasks = [
			{ id: 't1', title: 'Public', projectId: 'p1', status: 'open', members: [], organizationId: 'o1' },
			{ id: 't2', title: 'Secret', projectId: 'p2', status: 'open', members: [], organizationId: 'o1' },
			{ id: 't3', title: 'No project', projectId: null, status: 'open', members: [], organizationId: 'o1' }
		];
		const repo = (rows: any[]) => ({ find: jest.fn(async () => rows), findOne: jest.fn(async () => null) });
		const documentLinks: any = {
			find: jest.fn(async () => []),
			manager: {
				getRepository: (entity: any) => (entity.name === 'Task' ? repo(tasks) : repo([]))
			}
		};
		const projects: any = { hiddenProjectIds: jest.fn(async () => ['p2']) };
		const service = new TaskOverviewService(documentLinks, projects);

		const { rows } = await service.overview({ organizationId: 'o1', tenantId: 'te1' });

		expect(rows.map((r) => r.title).sort()).toEqual(['No project', 'Public']);
	});
});
