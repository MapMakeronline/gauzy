import { ITask } from '@gauzy/contracts';
import { normalise } from './open-tasks';

/**
 * GARD: the statuses the "Status" column puts first, in this order; the others follow in the order the organization
 * keeps its statuses in. The names are written as `normalise` gives them, English and Polish.
 */
const FIRST_STATUSES: ReadonlyArray<ReadonlySet<string>> = [
	new Set(['inprogress', 'wtoku', 'wtrakcie']),
	new Set(['open', 'otwarte', 'otwarty', 'otwarta'])
];

/**
 * The name of the status the "Status" column shows for the task: the one of its status record. The `value` of the
 * record keeps the name the status was created with, so it counts only for a record without a name, and the task's
 * own `status` only for a task without a record.
 */
function statusName(task: Partial<ITask>): string {
	return normalise(task?.taskStatus?.name) || normalise(task?.taskStatus?.value) || normalise(task?.status);
}

function group(name: string): number {
	const index = FIRST_STATUSES.findIndex((statuses) => statuses.has(name));
	return index < 0 ? FIRST_STATUSES.length : index;
}

/**
 * Compares two tasks by status: those in progress first, then the open ones, then the rest in the order the
 * organization keeps its statuses in, statuses at the same place by name, and a task without a status last.
 * Tasks in progress are equal to each other, and so are the open ones, whatever status record each has: the next
 * column of the sorting, or the title, puts them in order.
 */
export function compareByStatus(a: Partial<ITask>, b: Partial<ITask>): number {
	const [nameOfA, nameOfB] = [statusName(a), statusName(b)];
	const [groupOfA, groupOfB] = [group(nameOfA), group(nameOfB)];
	if (groupOfA !== groupOfB) {
		return groupOfA - groupOfB;
	}
	if (groupOfA < FIRST_STATUSES.length) {
		return 0;
	}
	const place = (task: Partial<ITask>) => task?.taskStatus?.order ?? Number.MAX_SAFE_INTEGER;
	return Number(!nameOfA) - Number(!nameOfB) || place(a) - place(b) || nameOfA.localeCompare(nameOfB, 'pl');
}
