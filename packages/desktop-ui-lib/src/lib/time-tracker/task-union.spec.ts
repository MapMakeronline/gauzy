/** GARD 0.2.6: with a team chosen the timer lists the employee's tasks and the team's (it listed "no tasks"). */
import { tasksNotIn, unionOfTasks } from './task-union';

const task = (id: string, updatedAt?: string) => ({ id, ...(updatedAt ? { updatedAt } : {}) });

describe('GARD: the tasks of the employee and of the team (task-union)', () => {
	it('a task of the employee without a team is listed next to the tasks of the team', () => {
		const mine = [task('INF-16', '2026-12-16T09:00:00Z')];
		const ofTeam = [task('SPR-5', '2026-12-15T09:00:00Z'), task('PLO-3', '2026-12-14T09:00:00Z')];

		expect(unionOfTasks([mine, ofTeam]).map(({ id }) => id)).toEqual(['INF-16', 'SPR-5', 'PLO-3']);
	});

	it('a task that is both the employee\'s and the team\'s is listed once (the first list gives the row)', () => {
		const mine = [{ ...task('A', '2026-12-16T09:00:00Z'), from: 'mine' }];
		const ofTeam = [{ ...task('A', '2026-12-16T09:00:00Z'), from: 'team' }, { ...task('B', '2026-12-10T09:00:00Z'), from: 'team' }];

		const rows = unionOfTasks([mine, ofTeam]);

		expect(rows.map(({ id }) => id)).toEqual(['A', 'B']);
		expect(rows[0].from).toBe('mine');
	});

	it('the task changed last comes first, whichever list it is from', () => {
		const mine = [task('old-mine', '2026-12-01T09:00:00Z')];
		const ofTeam = [task('new-team', '2026-12-16T09:00:00Z'), task('older-team', '2026-11-01T09:00:00Z')];

		expect(unionOfTasks([mine, ofTeam]).map(({ id }) => id)).toEqual(['new-team', 'old-mine', 'older-team']);
	});

	it('rows without a date keep the order they came in, after the dated ones', () => {
		expect(unionOfTasks([[task('a'), task('b')], [task('c', '2026-12-16T09:00:00Z'), task('d')]]).map(({ id }) => id)).toEqual([
			'c',
			'a',
			'b',
			'd'
		]);
	});

	it('empty and missing lists, and rows without an id, add nothing', () => {
		expect(unionOfTasks([null, undefined, [], [{} as any, task('a')]])).toEqual([task('a')]);
		expect(unionOfTasks([])).toEqual([]);
	});

	it('tasksNotIn: the rows the list does not have yet', () => {
		expect(tasksNotIn([task('a'), task('b'), task('c')], [task('b')]).map(({ id }) => id)).toEqual(['a', 'c']);
		expect(tasksNotIn(null, [task('b')])).toEqual([]);
		expect(tasksNotIn([task('a')], null).map(({ id }) => id)).toEqual(['a']);
	});
});
