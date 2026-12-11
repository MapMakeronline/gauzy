import { ITask, ITaskBulkChanges } from '@gauzy/contracts';
import { BoardRecord } from './board';
import { statusChanges } from './bulk-undo';

/*
 * The board's workflow columns. A board of statuses does not show a column per status the organization keeps: it shows
 * the office's five steps (who has nothing yet, who has work, what is being done, what waits for the AI check, what is
 * finished), and files every status under one of them. A card dropped in a column takes that column's status.
 */

/** Status names other tools write for the organization's own (Hubstaff's "Active" is an open task). */
const STATUS_ALIASES: Record<string, string> = { active: 'open' };

/**
 * A task as a board files it by status. A task without a status record (imported from Hubstaff) names its status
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

/** The columns of a status board, in order: the office's workflow, not every status the organization keeps. */
export const WORKFLOW_COLUMNS = ['unassigned', 'assigned', 'in-progress', 'ai-review', 'completed'] as const;
export type WorkflowColumn = (typeof WORKFLOW_COLUMNS)[number];

/** The organization's status a card dropped in a column takes (both open columns: open; who works on it is the task's). */
export const WORKFLOW_COLUMN_STATUS: Record<WorkflowColumn, string> = {
	unassigned: 'open',
	assigned: 'open',
	'in-progress': 'in-progress',
	'ai-review': 'do-sprawdzenia-ai',
	completed: 'completed'
};

/** The column of each status the organization keeps; one not named here stands with the open tasks. */
const STATUS_COLUMN: Record<string, WorkflowColumn> = {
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
export function workflowColumnOf(task: ITask, statuses: readonly BoardRecord[]): WorkflowColumn {
	const filed = withOrganizationStatus(task, statuses);
	const value = String(filed.taskStatus?.value ?? filed.status ?? '').toLowerCase();
	const column = STATUS_COLUMN[value];
	if (column) return column;
	return (task.members ?? []).length ? 'assigned' : 'unassigned';
}

/** Each task under its workflow column: the board files it by the column's key, in place of its status. */
export function fileInWorkflow(tasks: readonly ITask[], statuses: readonly BoardRecord[]): ITask[] {
	return tasks.map((task) => {
		const column = workflowColumnOf(task, statuses);
		return { ...task, taskStatusId: column, taskStatus: undefined, status: column } as unknown as ITask;
	});
}

/**
 * The change a card dropped in a workflow column makes: the organization's status of that column, or none when the
 * column means the same status as the one the task stands in (the two open columns differ only by who is on the task,
 * which is changed on the task itself) or the organization keeps no status of that name.
 */
export function workflowMoveChanges(
	task: ITask | undefined,
	column: string,
	statuses: readonly BoardRecord[]
): ITaskBulkChanges | null {
	if (!(WORKFLOW_COLUMNS as readonly string[]).includes(column)) return null;
	const wanted = WORKFLOW_COLUMN_STATUS[column as WorkflowColumn];
	const from = task ? WORKFLOW_COLUMN_STATUS[workflowColumnOf(task, statuses)] : null;
	if (from === wanted) return null;
	const status = statuses.find((record) => record.value === wanted);
	return status ? statusChanges({ id: status.id, value: status.value, name: status.value ?? status.label } as never) : null;
}
