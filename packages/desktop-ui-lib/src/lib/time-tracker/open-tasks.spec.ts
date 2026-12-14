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

	// Audit 14.12: these names were not known and the tasks stayed on the list.
	it.each([
		'Zamknięte',
		'Zamkniete',
		'Zamknięty',
		'Gotowe',
		'Wykonane',
		'Zrealizowane',
		'Archived',
		'Zarchiwizowane',
		'Finished',
		'Resolved',
		'Odrzucone',
		'Rejected',
		'Rozliczone'
	])('counts the status "%s" as closed', (status) => {
		expect(isClosedTask(task({ status }))).toBe(true);
	});

	describe('the status record of the server decides before the name', () => {
		it('a status the server marks as done closes the task, whatever it is called', () => {
			expect(isClosedTask(task({ status: 'Odebrane', taskStatus: { name: 'Odebrane', isDone: true } }))).toBe(true);
		});

		it('a status the server marks as to do or in progress keeps the task open, even with a "closed" name', () => {
			expect(isClosedTask(task({ status: 'Gotowe', taskStatus: { name: 'Gotowe', isInProgress: true } }))).toBe(false);
			expect(isClosedTask(task({ status: 'done', taskStatus: { name: 'done', isTodo: true } }))).toBe(false);
		});

		it('a status with none of the three marks (as "cancelled" on the server) is decided by its name', () => {
			const marks = { isTodo: false, isInProgress: false, isDone: false };
			expect(isClosedTask(task({ status: 'cancelled', taskStatus: { name: 'cancelled', ...marks } }))).toBe(true);
			expect(isClosedTask(task({ status: 'Wstrzymane', taskStatus: { name: 'Wstrzymane', ...marks } }))).toBe(false);
		});

		it('a task that came without its record is looked up in the statuses of the organization', () => {
			const statuses: any[] = [
				{ id: 's1', name: 'Odebrane', value: 'odebrane', isDone: true },
				{ id: 's2', name: 'Do sprawdzenia', value: 'do-sprawdzenia', isInProgress: true }
			];
			expect(isClosedTask(task({ status: 'Odebrane' }), statuses)).toBe(true);
			expect(isClosedTask(task({ status: 'odebrane' }), statuses)).toBe(true);
			expect(isClosedTask(task({ status: 'x', taskStatusId: 's1' }), statuses)).toBe(true);
			expect(isClosedTask(task({ status: 'Do sprawdzenia' }), statuses)).toBe(false);
			expect(isClosedTask(task({ status: 'Nieznane' }), statuses)).toBe(false);
			expect(withoutClosedTasks([task({ status: 'Odebrane' })], statuses)).toEqual([]);
		});
	});
});
