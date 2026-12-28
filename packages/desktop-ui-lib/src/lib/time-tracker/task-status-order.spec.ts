import { sortedByColumns } from './task-union';

describe('sorting by status (GARD: in progress, open, then the rest)', () => {
	const task = (id: string, name: string | null, order?: number, more: Record<string, unknown> = {}): any => ({
		id,
		title: id,
		status: name,
		taskStatus: name ? { name, order } : null,
		...more
	});
	const ids = (tasks: any[], sort: any) => sortedByColumns(tasks, sort).map(({ id }) => id);
	const byStatus = [{ field: 'taskStatus', direction: 'asc' }];

	it.each(['asc', 'desc'])(
		'in progress, open, the rest in the order of the organization, no status last (%s)',
		(direction) => {
			const tasks = [
				task('none', null),
				task('blocked', 'blocked', 5),
				task('open-1', 'open', 1),
				task('backlog', 'backlog', 0),
				task('progress', 'in-progress', 2),
				task('open-2', 'Otwarte', 7),
				task('progress-pl', 'W toku', 8)
			];
			expect(ids(tasks, [{ field: 'taskStatus', direction }])).toEqual([
				'progress',
				'progress-pl',
				'open-1',
				'open-2',
				'backlog',
				'blocked',
				'none'
			]);
		}
	);

	it('goes by the name the status has now, not by the one it was created with', () => {
		const renamed = {
			...task('renamed', 'Czeka na klienta', 4),
			status: 'open',
			taskStatus: { name: 'Czeka na klienta', value: 'open', order: 4 }
		};
		const tasks = [renamed, task('backlog', 'backlog', 0), task('open', 'open', 1)];
		expect(ids(tasks, byStatus)).toEqual(['open', 'backlog', 'renamed']);
	});

	it('uses the value of a record without a name, and the status of a task without a record', () => {
		const tasks = [
			task('backlog', 'backlog', 0),
			{ ...task('by-status', null), status: 'open' },
			{ ...task('by-value', null), taskStatus: { value: 'in-progress', order: 9 } }
		];
		expect(ids(tasks, byStatus)).toEqual(['by-value', 'by-status', 'backlog']);
	});

	it('keeps the tasks of a status together when statuses have no place, or the same one', () => {
		const tasks = [
			task('a', 'Odebrane'),
			task('b', 'Do sprawdzenia'),
			task('c', 'Odebrane'),
			task('d', 'Do sprawdzenia'),
			task('e', 'Wstrzymane', 3),
			task('f', 'Pilne', 3),
			task('g', 'Wstrzymane', 3)
		];
		expect(ids(tasks, byStatus)).toEqual(['f', 'e', 'g', 'b', 'd', 'a', 'c']);
	});

	it('lists tasks of the same status by title, whatever status record each has', () => {
		const tasks = [
			task('Zebranie', 'In progress', 2),
			task('Analiza', 'In progress', 5),
			task('Łąka', 'W toku', 1),
			task('Mapa', 'Open', 9),
			task('Druk', 'Otwarte', 0)
		];
		expect(ids(tasks, byStatus)).toEqual(['Analiza', 'Łąka', 'Zebranie', 'Druk', 'Mapa']);
	});

	it('keeps its order as the second column: in progress first within each sprint', () => {
		const sprint = (name: string) => ({ organizationSprint: { name } });
		const tasks = [
			task('a-backlog', 'backlog', 0, sprint('A')),
			task('a-open', 'open', 1, sprint('A')),
			task('a-progress', 'in-progress', 2, sprint('A')),
			task('b-open', 'open', 1, sprint('B')),
			task('b-progress', 'in-progress', 2, sprint('B'))
		];
		const sort = [{ field: 'organizationSprint', direction: 'asc' }, ...byStatus];
		expect(ids(tasks, sort)).toEqual(['a-progress', 'a-open', 'a-backlog', 'b-progress', 'b-open']);
	});

	it('is not applied when the sorting by status is off', () => {
		const tasks = [task('b', 'backlog', 0), task('a', 'in-progress', 2), task('c', 'open', 1)];
		expect(ids(tasks, [{ field: 'taskStatus', direction: null }])).toEqual(['a', 'b', 'c']);
		expect(ids(tasks, undefined)).toEqual(['a', 'b', 'c']);
	});
});
