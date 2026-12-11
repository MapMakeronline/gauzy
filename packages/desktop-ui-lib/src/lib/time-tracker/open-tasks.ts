import { ITask } from '@gauzy/contracts';

/**
 * GARD: the timer lists only tasks someone can still work on. A task is closed when its status
 * text, or the name or value of its status record, says it is done or cancelled, in any letter
 * case, with spaces, underscores or hyphens alike. A task with any other status, or none, stays.
 *
 * The filter runs in the timer, not on the server: the server can only keep the statuses it is
 * told to (`filters.statuses`), and an allow list would hide a team's own statuses.
 */
const CLOSED_STATUSES = new Set([
	'done',
	'completed',
	'complete',
	'closed',
	'cancelled',
	'canceled',
	'deleted',
	'usuniete',
	'usuniety',
	'zakonczone',
	'zakonczony',
	'zakonczona',
	'zrobione',
	'anulowane',
	'anulowany',
	'anulowana'
]);

function normalise(status: unknown): string {
	if (typeof status !== 'string') {
		return '';
	}
	return status
		.trim()
		.toLowerCase()
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/ł/g, 'l')
		.replace(/[\s_-]+/g, '');
}

function isClosedStatus(status: unknown): boolean {
	const name = normalise(status);
	return name !== '' && CLOSED_STATUSES.has(name);
}

/** Whether the task is done or cancelled, so the timer leaves it out. */
export function isClosedTask(task: Partial<ITask> | null | undefined): boolean {
	if (!task) {
		return false;
	}
	return (
		isClosedStatus(task.status) ||
		isClosedStatus(task.taskStatus?.name) ||
		isClosedStatus(task.taskStatus?.value)
	);
}

/** The tasks that are not done or cancelled, in the same order. */
export function withoutClosedTasks<T extends Partial<ITask>>(tasks: T[] | null | undefined): T[] {
	return Array.isArray(tasks) ? tasks.filter((task) => !isClosedTask(task)) : [];
}
