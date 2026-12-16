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
