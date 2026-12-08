import { ID, ITask } from '@gauzy/contracts';
import { boardFieldOf, boardOf, BoardRecord, isBoardMovable, moveChanges } from './board';

const statuses: BoardRecord[] = [
	{ id: 's-done' as ID, label: 'done', value: 'done', order: 2, color: '#0a0' },
	{ id: 's-open' as ID, label: 'open', value: 'open', order: 0 },
	{ id: 's-review' as ID, label: 'needs review', value: 'needs-review', order: 1 }
];

const task = (id: string, extra: Partial<ITask> = {}): ITask => ({ id, title: `Task ${id}`, ...extra }) as ITask;

describe('the board of a view', () => {
	it('stands for the grouping of the view, and for statuses when it names none', () => {
		expect(boardFieldOf('none')).toBe('status');
		expect(boardFieldOf(null)).toBe('status');
		expect(boardFieldOf('project')).toBe('project');
		expect(
			['status', 'priority', 'size', 'project', 'sprint'].every((field) => isBoardMovable(field as never))
		).toBe(true);
		expect(['assignee', 'team', 'label'].some((field) => isBoardMovable(field as never))).toBe(false);
	});

	it('shows every status in the order of the workflow, empty ones included', () => {
		const board = boardOf(
			[
				task('t1', {
					taskStatusId: 's-open' as ID,
					number: 7,
					prefix: 'API',
					project: { name: 'Api' } as never
				}),
				task('t2', { taskStatusId: 's-done' as ID })
			],
			'status',
			statuses,
			[
				{ key: 's-open' as ID, label: 'open', count: 12 },
				{ key: 's-done' as ID, label: 'done', count: 1 }
			]
		);
		expect(board.movable).toBe(true);
		expect(board.columns).toEqual([
			{ id: 's-open', label: 'open', color: null, count: null },
			{ id: 's-review', label: 'needs review', color: null, count: null },
			{ id: 's-done', label: 'done', color: '#0a0', count: null }
		]);
		expect(board.cards.map((card) => [card.id, card.column])).toEqual([
			['t1', 's-open'],
			['t2', 's-done']
		]);
		expect(board.cards[0]).toMatchObject({ taskId: 't1', title: 'Task t1', reference: 'API-7', project: 'Api' });
	});

	it('adds a column found only among the tasks, and the column of no value last, only when it holds a task', () => {
		const none = (key: string) => (key ? '' : 'None');
		const withUnset = boardOf(
			[task('t1'), task('t2', { taskStatusId: 's-project' as ID })],
			'status',
			statuses,
			null,
			none
		);
		expect(withUnset.columns.map((column) => column.id)).toEqual(['s-open', 's-review', 's-done', 's-project', '']);
		expect(withUnset.columns[4].label).toBe('None');
		expect(boardOf([task('t2', { taskStatusId: 's-open' as ID })], 'status', statuses, null).columns).toHaveLength(
			3
		);
		// The platform counted tasks without a project beyond the ones read: their column shows.
		const counted = boardOf([], 'project', [], [{ key: null, label: null, count: 4 }], none);
		expect(counted.columns[0]).toEqual({ id: '', label: 'None', color: null, count: 4 });
	});

	it('puts a task that only names its status, or holds a record of another scope, under the status of that name', () => {
		const board = boardOf(
			[
				task('t1', { status: 'open' as never }),
				task('t2', { taskStatusId: 's-global' as ID, status: 'done' as never }),
				task('t3', { taskStatusId: 's-global' as ID, taskStatus: { value: 'needs-review' } as never }),
				task('t4', { status: 'gone' as never })
			],
			'status',
			statuses,
			// Counted by record, which is not how the tasks stand: left out.
			[{ key: null, label: null, count: 2 }]
		);
		expect(board.cards.map((card) => card.column)).toEqual(['s-open', 's-done', 's-review', '']);
		expect(board.columns.map((column) => [column.id, column.count])).toEqual([
			['s-open', null],
			['s-review', null],
			['s-done', null],
			['', null]
		]);
	});

	it('shows only the groups in use on a project board, named by the platform or by the records', () => {
		const board = boardOf(
			[task('t1', { projectId: 'p2' as ID }), task('t2')],
			'project',
			[
				{ id: 'p1' as ID, label: 'Alpha' },
				{ id: 'p2' as ID, label: 'Beta' },
				{ id: 'p3' as ID, label: 'Unused' }
			],
			[{ key: 'p1' as ID, label: null, count: 3 }]
		);
		expect(board.columns.map((column) => [column.id, column.label, column.count])).toEqual([
			['p1', 'Alpha', 3],
			['p2', 'Beta', null],
			['', '', null]
		]);
	});

	it('shows a task under each of its assignees, on a board that is read only', () => {
		const members = [
			{ id: 'e1', fullName: 'Ann Lee', user: { imageUrl: 'ann.png' } },
			{ id: 'e2', user: { firstName: 'Bo', lastName: 'Ray' } }
		];
		const board = boardOf(
			[task('t1', { members: members as never })],
			'assignee',
			[],
			[
				{ key: 'e1' as ID, label: 'Ann Lee', count: 1 },
				{ key: 'e2' as ID, label: 'Bo Ray', count: 1 }
			]
		);
		expect(board.movable).toBe(false);
		expect(board.cards.map((card) => [card.id, card.taskId, card.column])).toEqual([
			['t1|e1', 't1', 'e1'],
			['t1|e2', 't1', 'e2']
		]);
		expect(board.cards[0].people).toEqual([
			{ id: 'e1', name: 'Ann Lee', imageUrl: 'ann.png' },
			{ id: 'e2', name: 'Bo Ray', imageUrl: null }
		]);
		expect(moveChanges('assignee', 'e2', [])).toBeNull();
	});
});

describe('a card dropped in a column', () => {
	it('sets the status by its record, and by its name where it is one of the platform values', () => {
		expect(moveChanges('status', 's-done', statuses)).toEqual({ taskStatusId: 's-done', status: 'done' });
		// A custom status is named by its id alone.
		expect(moveChanges('status', 's-review', statuses)).toEqual({ taskStatusId: 's-review' });
	});

	it('sets or clears a project and a sprint, and refuses what is no record', () => {
		const records = [{ id: 'p1' as ID, label: 'Alpha' }];
		expect(moveChanges('project', 'p1', records)).toEqual({ projectId: 'p1' });
		expect(moveChanges('project', '', records)).toEqual({ projectId: null });
		expect(moveChanges('sprint', '', [])).toEqual({ organizationSprintId: null });
		expect(moveChanges('sprint', 'p1', records)).toEqual({ organizationSprintId: 'p1' });
		expect(moveChanges('project', 'gone', records)).toBeNull();
		// A task keeps a status, a priority and a size once it has one.
		expect(moveChanges('status', '', statuses)).toBeNull();
		expect(moveChanges('priority', '', [])).toBeNull();
	});
});
