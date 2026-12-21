import { sortedByStatus } from './task-status-order';

describe('sortedByStatus (GARD: in progress, open, then the rest)', () => {
	const task = (id: string, name: string | null, order?: number): any => ({
		id,
		status: name,
		taskStatus: name ? { name, order } : null
	});
	const tasks = [
		task('none', null),
		task('blocked', 'blocked', 5),
		task('open-1', 'open', 1),
		task('backlog', 'backlog', 0),
		task('progress', 'in-progress', 2),
		task('open-2', 'Otwarte', 7),
		task('progress-pl', 'W toku', 8)
	];
	const ids = (sort: any) => sortedByStatus(tasks, sort).map(({ id }) => id);
	const expected = ['progress', 'progress-pl', 'open-1', 'open-2', 'backlog', 'blocked', 'none'];

	it.each(['asc', 'desc'])('sorted by status (%s)', (direction) => {
		expect(ids([{ field: 'taskStatus', direction }])).toEqual(expected);
	});

	it('keeps the order of the server when the sorting by status is off, or another column was clicked last', () => {
		const asTheyCame = tasks.map(({ id }) => id);
		expect(ids([{ field: 'taskStatus', direction: null }])).toEqual(asTheyCame);
		expect(
			ids([
				{ field: 'title', direction: 'asc' },
				{ field: 'taskStatus', direction: 'asc' }
			])
		).toEqual(asTheyCame);
		expect(ids(undefined)).toEqual(asTheyCame);
	});
});
