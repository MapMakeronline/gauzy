import { ID, ITaskOverviewPerson, ITaskOverviewRow, TaskStatusEnum } from '@gauzy/contracts';

const FINISHED = new Set<string>([TaskStatusEnum.DONE, TaskStatusEnum.COMPLETED, TaskStatusEnum.CANCELLED]);

/** Whether a task is finished: its status record says done, or its status is done, completed or cancelled. */
export function isOverviewTaskDone(task: { status?: string; taskStatus?: { isDone?: boolean; name?: string } | null }): boolean {
	if (task.taskStatus?.isDone) return true;
	return FINISHED.has(String(task.status || task.taskStatus?.name || '').trim().toLowerCase());
}

/** The task key the lists show (`STR-41`), else `#41`. */
export function overviewKeyOf(task: { taskNumber?: string; prefix?: string; number?: number }): string {
	if (task.taskNumber) return task.taskNumber;
	if (typeof task.number !== 'number') return '';
	return task.prefix ? `${task.prefix}-${task.number}` : `#${task.number}`;
}

/** A person's name as the overview shows it: the user's name, else first and last name. */
export function personName(user?: { name?: string; firstName?: string; lastName?: string } | null): string {
	return user?.name?.trim() || [user?.firstName, user?.lastName].filter((part) => !!part?.trim()).join(' ').trim();
}

/** Monday 00:00 of the week `now` is in, in the server's zone. */
export function mondayOf(now: Date): Date {
	const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
	const day = start.getDay(); // 0 = Sunday
	start.setDate(start.getDate() - (day === 0 ? 6 : day - 1));
	return start;
}

/** One time entry as the overview counts it. */
export interface IOverviewTimeLog {
	taskId?: ID | null;
	startedAt?: Date | string | null;
	stoppedAt?: Date | string | null;
	isRunning?: boolean;
}

/**
 * The seconds logged on each task, ever and since `weekStart`. A running timer counts up to `now`; an entry that began
 * before the week counts only its part inside it.
 */
export function sumWorked(
	logs: IOverviewTimeLog[],
	weekStart: Date,
	now: Date = new Date()
): Map<ID, { worked: number; workedThisWeek: number }> {
	const totals = new Map<ID, { worked: number; workedThisWeek: number }>();
	for (const log of logs) {
		if (!log.taskId || !log.startedAt) continue;
		const start = new Date(log.startedAt).getTime();
		const stop = log.stoppedAt && !log.isRunning ? new Date(log.stoppedAt).getTime() : now.getTime();
		if (!(stop > start)) continue;
		const entry = totals.get(log.taskId) ?? { worked: 0, workedThisWeek: 0 };
		entry.worked += (stop - start) / 1000;
		const weekFrom = Math.max(start, weekStart.getTime());
		if (stop > weekFrom) entry.workedThisWeek += (stop - weekFrom) / 1000;
		totals.set(log.taskId, entry);
	}
	for (const entry of totals.values()) {
		entry.worked = Math.round(entry.worked);
		entry.workedThisWeek = Math.round(entry.workedThisWeek);
	}
	return totals;
}

/** Whether a task's due date has passed (before today) while it is still open. */
export function isOverdue(dueDate: Date | string | null | undefined, done: boolean, now: Date = new Date()): boolean {
	if (done || !dueDate) return false;
	const today = new Date(now.getFullYear(), now.getMonth(), now.getDate()).getTime();
	return new Date(dueDate).getTime() < today;
}

/**
 * The overview's order: overdue first, then by due date (none last), then by key. What a reader acts on first is at the
 * top.
 */
export function sortOverview(rows: ITaskOverviewRow[]): ITaskOverviewRow[] {
	const due = (row: ITaskOverviewRow) => (row.dueDate ? new Date(row.dueDate).getTime() : Number.MAX_SAFE_INTEGER);
	return [...rows].sort(
		(a, b) => Number(b.isOverdue) - Number(a.isOverdue) || due(a) - due(b) || a.key.localeCompare(b.key, 'pl')
	);
}

/** People by id, once each, in name order. */
export function uniquePeople(people: ITaskOverviewPerson[]): ITaskOverviewPerson[] {
	const byId = new Map<ID, ITaskOverviewPerson>();
	for (const person of people) if (person?.id && person.name && !byId.has(person.id)) byId.set(person.id, person);
	return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
}
