/** GARD: which task of the employee is the break ("Przerwa"). */
import { BREAK_TASK_TITLE, isBreakTitle, pickBreakTask, recallBreakTask, rememberBreakTask } from './break-task';

const task = (id: string, title: string, projectId: string | null, createdAt = '2026-12-01T08:00:00Z') =>
	({ id, title, projectId, createdAt }) as any;

describe('GARD: the break task', () => {
	beforeEach(() => localStorage.clear());

	it('is called "Przerwa"', () => {
		expect(BREAK_TASK_TITLE).toBe('Przerwa');
	});

	it.each(['Przerwa', 'przerwa', 'PRZERWA', '  Przerwa ', 'Przerwą', 'przerwá'])('"%s" is a break', (title) => {
		expect(isBreakTitle(title)).toBe(true);
	});

	it.each(['Scrum + przerwa', 'Przerwa obiadowa', 'Przerwy', 'Prognoza', '', null, undefined])(
		'"%s" is not a break: the whole title must be the name',
		(title) => {
			expect(isBreakTitle(title)).toBe(false);
		}
	);

	it('no task called "Przerwa": none', () => {
		expect(pickBreakTask([task('t1', 'Prognoza', 'pA')], 'pA')).toBeNull();
		expect(pickBreakTask([], 'pA')).toBeNull();
		expect(pickBreakTask(null)).toBeNull();
	});

	it('the task comes with its own project, so the project and the task switch together', () => {
		expect(pickBreakTask([task('t1', 'Prognoza', 'pA'), task('b1', 'Przerwa', 'pInternal')], 'pA')).toEqual({
			id: 'b1',
			projectId: 'pInternal'
		});
		expect(pickBreakTask([{ id: 'b2', title: 'Przerwa', project: { id: 'pX' } } as any], 'pA')).toEqual({
			id: 'b2',
			projectId: 'pX'
		});
		expect(pickBreakTask([task('b3', 'przerwa', null)], 'pA')).toEqual({ id: 'b3', projectId: null });
	});

	it('several: the one of the running project first, else the oldest, whatever the order listed', () => {
		const older = task('b-old', 'Przerwa', 'pB', '2026-11-01T08:00:00Z');
		const newer = task('b-new', 'Przerwa', 'pC', '2026-12-10T08:00:00Z');
		const ofRunning = task('b-run', 'PRZERWA', 'pA', '2026-12-12T08:00:00Z');

		expect(pickBreakTask([newer, older], 'pA')?.id).toBe('b-old');
		expect(pickBreakTask([older, newer], 'pA')?.id).toBe('b-old');
		expect(pickBreakTask([newer, older, ofRunning], 'pA')?.id).toBe('b-run');
		expect(pickBreakTask([newer, older, ofRunning], null)?.id).toBe('b-old');
	});

	it('is remembered for the employee, for a switch without a connection, and forgotten when it is gone', () => {
		rememberBreakTask('emp-1', { id: 'b1', projectId: 'pA' });
		expect(recallBreakTask('emp-1')).toEqual({ id: 'b1', projectId: 'pA' });
		expect(recallBreakTask('emp-2')).toBeNull();

		rememberBreakTask('emp-1', null);
		expect(recallBreakTask('emp-1')).toBeNull();
	});
});
