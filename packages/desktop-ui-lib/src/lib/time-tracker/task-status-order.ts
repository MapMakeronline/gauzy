import { ITask } from '@gauzy/contracts';
import { normalise } from './open-tasks';

/** One column of the sorting of a table, as angular2-smart-table keeps it (the column clicked last first). */
interface ColumnSort {
	field: string;
	direction?: string | null;
}

/**
 * GARD: the statuses the "Status" column puts first, in this order; the others follow in the order the organization
 * keeps its statuses in. The names are written as `normalise` gives them, English and Polish.
 */
const FIRST_STATUSES: ReadonlyArray<ReadonlySet<string>> = [
	new Set(['inprogress', 'wtoku', 'wtrakcie']),
	new Set(['open', 'otwarte', 'otwarty', 'otwarta'])
];

function group(task: Partial<ITask>): number {
	const names = [task?.taskStatus?.value, task?.taskStatus?.name, task?.status].map(normalise);
	const index = FIRST_STATUSES.findIndex((statuses) => names.some((name) => statuses.has(name)));
	return index < 0 ? FIRST_STATUSES.length : index;
}

/**
 * The tasks with those in progress first, then the open ones, then the rest, when the table is sorted by status;
 * in the order they came otherwise. There is one order only, whatever the direction (see `sortOneWay`).
 *
 * @param tasks The tasks, as the server sorted them.
 * @param sort The sorting of the table.
 */
export function sortedByStatus<T extends Partial<ITask>>(tasks: T[], sort: ColumnSort[] | null | undefined): T[] {
	const active = (sort ?? []).find(({ direction }) => !!direction);
	if (active?.field !== 'taskStatus') {
		return tasks;
	}
	const place = (task: T) => task?.taskStatus?.order ?? Number.MAX_SAFE_INTEGER;
	return [...tasks].sort((a, b) => {
		const byGroup = group(a) - group(b);
		return byGroup || (group(a) < FIRST_STATUSES.length ? 0 : place(a) - place(b));
	});
}
