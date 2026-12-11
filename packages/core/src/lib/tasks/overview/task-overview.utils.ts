import { ID, ITaskOverviewPerson, ITaskOverviewRow, TaskStatusEnum } from '@gauzy/contracts';

/**
 * The statuses that end a task. Besides the platform's own, Hubstaff's "Deleted" and "Archived": tasks imported with
 * them are gone from Hubstaff, and counted as open they filled the overview with thousands of dead tasks.
 */
const FINISHED = new Set<string>([TaskStatusEnum.DONE, TaskStatusEnum.COMPLETED, TaskStatusEnum.CANCELLED, 'deleted', 'archived']);

/** Whether a task is finished: its status record says done, or its status is one of {@link FINISHED} (any case). */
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

/** One finished task as the estimate guess learns from it: its project, type and the seconds it took. */
export interface IFinishedTaskSample {
	projectId?: ID | null;
	issueType?: string | null;
	seconds: number;
}

/** Fewer finished tasks than this make no guess. */
export const GUESS_MIN_SAMPLES = 3;

/** Guesses are rounded to this many seconds (a quarter of an hour). */
const GUESS_STEP = 900;

function median(values: number[]): number {
	const sorted = [...values].sort((a, b) => a - b);
	const mid = Math.floor(sorted.length / 2);
	return sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2;
}

/**
 * A guess for a task without an estimate: the median time of finished tasks of its type in its project, else of its type
 * in the organization, else of any type in its project, each needing {@link GUESS_MIN_SAMPLES} tasks; `null` when none
 * has enough.
 */
export function estimateGuesser(
	samples: IFinishedTaskSample[],
	minSamples = GUESS_MIN_SAMPLES
): (task: { projectId?: ID | null; issueType?: string | null }) => { seconds: number; from: number } | null {
	const groups = new Map<string, number[]>();
	const add = (key: string, seconds: number) => {
		const list = groups.get(key) ?? [];
		list.push(seconds);
		groups.set(key, list);
	};
	const type = (value?: string | null) => String(value || '').trim().toLowerCase();
	for (const sample of samples) {
		if (!(sample.seconds > 0)) continue;
		if (sample.projectId) add(`p:${sample.projectId}|t:${type(sample.issueType)}`, sample.seconds);
		add(`t:${type(sample.issueType)}`, sample.seconds);
		if (sample.projectId) add(`p:${sample.projectId}`, sample.seconds);
	}
	return (task) => {
		const keys = [
			...(task.projectId ? [`p:${task.projectId}|t:${type(task.issueType)}`] : []),
			`t:${type(task.issueType)}`,
			...(task.projectId ? [`p:${task.projectId}`] : [])
		];
		for (const key of keys) {
			const list = groups.get(key);
			if (list && list.length >= minSamples) {
				return { seconds: Math.max(GUESS_STEP, Math.round(median(list) / GUESS_STEP) * GUESS_STEP), from: list.length };
			}
		}
		return null;
	};
}
