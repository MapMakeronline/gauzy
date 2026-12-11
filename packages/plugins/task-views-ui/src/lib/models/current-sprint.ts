import { ITask } from '@gauzy/contracts';
import { BoardRecord } from './board';

/** A sprint as the sprint board reads it: its dates decide whether it runs, not its hand-set status. */
export interface SprintLike {
	id?: string | null;
	name?: string | null;
	startDate?: string | Date | null;
	endDate?: string | Date | null;
	projectId?: string | null;
}

const time = (value: string | Date | null | undefined): number | null => {
	if (!value) return null;
	const at = new Date(value).getTime();
	return Number.isNaN(at) ? null : at;
};

/** The sprints with both dates, earliest first. */
export function datedSprints<T extends SprintLike>(sprints: readonly T[]): T[] {
	return sprints
		.filter((sprint) => time(sprint.startDate) !== null && time(sprint.endDate) !== null)
		.sort((a, b) => time(a.startDate)! - time(b.startDate)! || time(a.endDate)! - time(b.endDate)!);
}

/**
 * The sprint the board opens on, from the dates alone (the status of a sprint is set by hand and is often stale):
 * the one running now; of several running at once, the shortest (a week's sprint over a test fortnight), then the
 * latest begun. Between two sprints (a weekend) the next to begin; after the last one, the last one.
 */
export function currentSprint<T extends SprintLike>(sprints: readonly T[], now = Date.now()): T | null {
	const dated = datedSprints(sprints);
	const running = dated
		.filter((sprint) => time(sprint.startDate)! <= now && now <= time(sprint.endDate)!)
		.sort((a, b) => {
			const length = (s: T) => time(s.endDate)! - time(s.startDate)!;
			return length(a) - length(b) || time(b.startDate)! - time(a.startDate)!;
		});
	if (running.length) return running[0];
	const next = dated.find((sprint) => time(sprint.startDate)! > now);
	return next ?? dated[dated.length - 1] ?? null;
}

/** Status names other tools write for the organization's own (Hubstaff's "Active" is an open task). */
const STATUS_ALIASES: Record<string, string> = { active: 'open' };

/**
 * A task as the board files it by status. A task without a status record (imported from Hubstaff) names its status
 * as text, in its own case ("Completed", "Active"): it goes under the organization's status of that name, matched
 * without case, so the board shows one column per status, as the organization orders them.
 */
export function withOrganizationStatus(task: ITask, statuses: readonly BoardRecord[]): ITask {
	if (task.taskStatusId || !task.status) return task;
	const text = String(task.status).trim().toLowerCase();
	const wanted = STATUS_ALIASES[text] ?? text;
	const record = statuses.find((status) => String(status.value ?? '').toLowerCase() === wanted);
	return record ? ({ ...task, status: record.value } as ITask) : task;
}

/** The columns of the sprint board, in order: the office's workflow, not every status the organization keeps. */
export const SPRINT_COLUMNS = ['unassigned', 'assigned', 'in-progress', 'ai-review', 'completed'] as const;
export type SprintColumn = (typeof SPRINT_COLUMNS)[number];

/** The organization's status a card dropped in a column takes (both open columns: open; who works on it is the task's). */
export const SPRINT_COLUMN_STATUS: Record<SprintColumn, string> = {
	unassigned: 'open',
	assigned: 'open',
	'in-progress': 'in-progress',
	'ai-review': 'do-sprawdzenia-ai',
	completed: 'completed'
};

/** The column of each status the organization keeps; one not named here stands with the open tasks. */
const STATUS_COLUMN: Record<string, SprintColumn> = {
	'in-progress': 'in-progress',
	blocked: 'in-progress',
	custom: 'in-progress',
	'ready-for-review': 'ai-review',
	'in-review': 'ai-review',
	'do-sprawdzenia-ai': 'ai-review',
	done: 'completed',
	completed: 'completed',
	cancelled: 'completed'
};

/**
 * The column a task stands in: by its status, matched without case (Hubstaff's "Active" is open); an open task (or one
 * in the backlog, or without a status) under "unassigned" or "assigned" by whether anyone is on it.
 */
export function sprintColumnOf(task: ITask, statuses: readonly BoardRecord[]): SprintColumn {
	const filed = withOrganizationStatus(task, statuses);
	const value = String(filed.taskStatus?.value ?? filed.status ?? '').toLowerCase();
	const column = STATUS_COLUMN[value];
	if (column) return column;
	return (task.members ?? []).length ? 'assigned' : 'unassigned';
}
