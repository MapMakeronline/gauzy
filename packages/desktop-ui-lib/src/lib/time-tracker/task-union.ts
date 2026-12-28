/**
 * GARD: with a team chosen, the timer lists the tasks assigned to the employee AND the tasks of the team.
 *
 * It used to ask the server for the tasks that are both (assigned to the employee and linked to the team): a task
 * assigned to the employee in a project, without a team, was not listed, and the table said "no tasks". The server
 * has no request for "one or the other", so the two lists are read and put together here.
 */

interface Row {
	id?: string;
	updatedAt?: Date | string | null;
}

function changedAt(row: Row): number {
	const time = row?.updatedAt ? new Date(row.updatedAt).getTime() : NaN;
	return Number.isNaN(time) ? 0 : time;
}

/**
 * The rows of all the lists, each once (the first list that has a row gives it), the one changed last first, as the
 * server orders a single list. Rows changed at the same time keep the order they came in.
 */
export function unionOfTasks<T extends Row>(lists: (T[] | null | undefined)[]): T[] {
	const byId = new Map<string, T>();
	for (const list of lists ?? []) {
		for (const row of list ?? []) {
			if (row?.id && !byId.has(row.id)) {
				byId.set(row.id, row);
			}
		}
	}
	return [...byId.values()].sort((a, b) => changedAt(b) - changedAt(a));
}

/** The rows of `rows` that `known` does not have. */
export function tasksNotIn<T extends Row>(rows: T[] | null | undefined, known: Row[] | null | undefined): T[] {
	const ids = new Set((known ?? []).map((row) => row?.id));
	return (rows ?? []).filter((row) => !!row?.id && !ids.has(row.id));
}

/** One column of the sorting of a table (the column clicked last first), as angular2-smart-table keeps it. */
interface ColumnSort {
	field: string;
	direction?: string | null;
}

/** What the table sorts a column by, as the server does (see `sortRelations` of the table). */
const COLUMN_VALUES: Record<string, (row: any) => string | number | null | undefined> = {
	title: (row) => row?.title,
	organizationSprint: (row) => row?.organizationSprint?.name,
	taskStatus: (row) => row?.taskStatus?.order
};

/**
 * The rows in the order the table is sorted in, and by title, A to Z with the Polish letters in their place, where
 * that leaves rows equal: so a table without a sorted column is alphabetical. A row without a value comes last
 * ascending and first descending, as Postgres has it.
 */
export function sortedByColumns<T>(rows: T[], sort: ColumnSort[] | null | undefined): T[] {
	const columns = [
		...(sort ?? []).filter(({ field, direction }) => !!direction && !!COLUMN_VALUES[field]),
		{ field: 'title', direction: 'asc' }
	];
	return [...rows].sort((a, b) => {
		for (const { field, direction } of columns) {
			const [x, y] = [COLUMN_VALUES[field](a) ?? null, COLUMN_VALUES[field](b) ?? null];
			let order: number;
			if (x === null || y === null) {
				order = Number(x === null) - Number(y === null);
			} else {
				order =
					typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y), 'pl');
			}
			if (order) {
				return direction?.toLowerCase() === 'desc' ? -order : order;
			}
		}
		return 0;
	});
}
