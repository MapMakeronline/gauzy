import { ITask, ITaskStatus } from '@gauzy/contracts';

/**
 * GARD: the timer lists only tasks someone can still work on.
 *
 * Whether a task is closed is decided in this order:
 * 1. by the status record of the task as the server keeps it (`taskStatus`, or the organization's status with the
 *    task's status name): the server marks every status as "to do", "in progress" or "done". A status marked
 *    done closes the task, one marked to do or in progress keeps it open, whatever the status is called. This is
 *    what makes a team's own statuses work ("Odebrane", "Rozliczone"...).
 * 2. by the name, when the server says nothing about the status (no record, or none of the three marks, as with
 *    "cancelled"): a list of names for done and cancelled, English and Polish, in any letter case, with spaces,
 *    underscores, hyphens and Polish letters alike.
 * A task with any other status, or none, stays.
 *
 * The filter runs in the timer, not on the server: the server can only keep the statuses it is told to
 * (`filters.statuses`), and an allow list would hide a team's own statuses.
 */
const CLOSED_STATUSES = new Set([
	// English
	'done',
	'completed',
	'complete',
	'closed',
	'finished',
	'resolved',
	'archived',
	'cancelled',
	'canceled',
	'rejected',
	'wontfix',
	'wontdo',
	'deleted',
	// Polish (without Polish letters: see normalise)
	'usuniete',
	'usuniety',
	'usunieta',
	'zakonczone',
	'zakonczony',
	'zakonczona',
	'ukonczone',
	'ukonczony',
	'ukonczona',
	'zrobione',
	'zrobiony',
	'zrobiona',
	'gotowe',
	'gotowy',
	'gotowa',
	'wykonane',
	'wykonany',
	'wykonana',
	'zrealizowane',
	'zrealizowany',
	'zrealizowana',
	'zamkniete',
	'zamkniety',
	'zamknieta',
	'zarchiwizowane',
	'zarchiwizowany',
	'zarchiwizowana',
	'archiwum',
	'rozliczone',
	'rozliczony',
	'rozliczona',
	'odrzucone',
	'odrzucony',
	'odrzucona',
	'anulowane',
	'anulowany',
	'anulowana'
]);

/** The name of a status without letter case, spaces, underscores, hyphens and Polish letters. */
export function normalise(status: unknown): string {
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

/** The status record of the task: its own, or the organization's status called like the task's status. */
function statusRecord(task: Partial<ITask>, statuses?: ITaskStatus[] | null): Partial<ITaskStatus> | null {
	if (task.taskStatus) {
		return task.taskStatus;
	}
	const name = normalise(task.status);
	if (!name || !Array.isArray(statuses)) {
		return null;
	}
	if (task.taskStatusId) {
		const byId = statuses.find((status) => status?.id === task.taskStatusId);
		if (byId) {
			return byId;
		}
	}
	return statuses.find((status) => normalise(status?.name) === name || normalise(status?.value) === name) ?? null;
}

/**
 * Whether the task is done or cancelled, so the timer leaves it out.
 *
 * @param task The task.
 * @param statuses The statuses of the organization (for a task that came without its status record).
 */
export function isClosedTask(task: Partial<ITask> | null | undefined, statuses?: ITaskStatus[] | null): boolean {
	if (!task) {
		return false;
	}
	const record = statusRecord(task, statuses);
	if (record?.isDone === true) {
		return true;
	}
	if (record?.isTodo === true || record?.isInProgress === true) {
		return false;
	}
	return (
		isClosedStatus(task.status) ||
		isClosedStatus(record?.name) ||
		isClosedStatus(record?.value) ||
		isClosedStatus(record?.template)
	);
}

/** The tasks that are not done or cancelled, in the same order. */
export function withoutClosedTasks<T extends Partial<ITask>>(
	tasks: T[] | null | undefined,
	statuses?: ITaskStatus[] | null
): T[] {
	return Array.isArray(tasks) ? tasks.filter((task) => !isClosedTask(task, statuses)) : [];
}
