import { ITask } from '@gauzy/contracts';
import { isClosedTask, withoutClosedTasks } from './open-tasks';

const task = (fields: Record<string, unknown>) => ({ id: String(Math.random()), ...fields }) as Partial<ITask>;

describe('open tasks (GARD)', () => {
	it.each(['done', 'Done', 'COMPLETED', 'completed', 'Closed', 'cancelled', 'Canceled', ' done ', 'Deleted', 'Usunięte'])(
		'counts the status text "%s" as closed',
		(status) => {
			expect(isClosedTask(task({ status }))).toBe(true);
		}
	);

	it.each(['Zakończone', 'zakonczone', 'Anulowane', 'zrobione'])('counts the Polish status "%s" as closed', (status) => {
		expect(isClosedTask(task({ status }))).toBe(true);
	});

	it('looks at the name and the value of the status record as well', () => {
		expect(isClosedTask(task({ status: 'open', taskStatus: { name: 'Completed' } }))).toBe(true);
		expect(isClosedTask(task({ taskStatus: { value: 'cancelled' } }))).toBe(true);
	});

	it.each(['open', 'in-progress', 'In Progress', 'blocked', 'ready-for-review', 'in-review', 'Doing', 'custom', ''])(
		'keeps a task with the status "%s"',
		(status) => {
			expect(isClosedTask(task({ status }))).toBe(false);
		}
	);

	it('keeps a task without a status, and does not throw on nothing', () => {
		expect(isClosedTask(task({}))).toBe(false);
		expect(isClosedTask(task({ status: null, taskStatus: null }))).toBe(false);
		expect(isClosedTask(null)).toBe(false);
		expect(isClosedTask(undefined)).toBe(false);
	});

	it('does not take a word that only contains a closed one', () => {
		expect(isClosedTask(task({ status: 'undone' }))).toBe(false);
		expect(isClosedTask(task({ status: 'done soon' }))).toBe(false);
	});

	it('drops the closed tasks and keeps the order of the rest', () => {
		const a = task({ status: 'open' });
		const b = task({ status: 'done' });
		const c = task({ status: 'in-progress' });
		const d = task({ taskStatus: { name: 'Cancelled' } });
		expect(withoutClosedTasks([a, b, c, d])).toEqual([a, c]);
	});

	it('gives an empty list for no list', () => {
		expect(withoutClosedTasks(null)).toEqual([]);
		expect(withoutClosedTasks(undefined)).toEqual([]);
	});
});
