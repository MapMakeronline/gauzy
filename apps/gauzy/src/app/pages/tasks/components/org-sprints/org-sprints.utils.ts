import { ID, IOrganizationSprint, ITask, TaskStatusEnum } from '@gauzy/contracts';

const FINISHED = new Set<string>([TaskStatusEnum.DONE, TaskStatusEnum.COMPLETED, TaskStatusEnum.CANCELLED]);

export function isFinished(task: Pick<ITask, 'status' | 'taskStatus'>): boolean {
	if (task.taskStatus?.isDone) return true;
	return FINISHED.has(String(task.status || task.taskStatus?.name || '').trim().toLowerCase());
}

/** Whether a sprint is over: completed, or switched off by the old Complete button. */
export function isClosed(sprint: Pick<IOrganizationSprint, 'status' | 'isActive'>): boolean {
	return sprint.status === 'completed' || sprint.isActive === false;
}

/** The sprints of the page: current ones (today within their dates) and the next ones, each in date order. */
export function sectionsOf(
	sprints: IOrganizationSprint[],
	visibleProjectIds: ReadonlySet<ID>,
	today: Date
): { current: IOrganizationSprint[]; next: IOrganizationSprint[] } {
	const day = (d?: Date | string | null) => (d ? new Date(d).getTime() : NaN);
	const now = today.getTime();
	const open = sprints.filter((s) => !isClosed(s) && s.projectId && visibleProjectIds.has(s.projectId));
	const byStart = (a: IOrganizationSprint, b: IOrganizationSprint) => (day(a.startDate) || 0) - (day(b.startDate) || 0);
	const current = open.filter((s) => {
		const start = day(s.startDate);
		const end = day(s.endDate);
		return (Number.isNaN(start) || start <= now) && (Number.isNaN(end) || end >= now - 24 * 3600 * 1000);
	});
	const next = open.filter((s) => !current.includes(s) && day(s.startDate) > now);
	return { current: current.sort(byStart), next: next.sort(byStart) };
}

/** A sprint's tasks shown under the switch: everyone's, or the signed-in person's. */
export function tasksShown(sprint: IOrganizationSprint, mineOnly: boolean, employeeId?: ID): ITask[] {
	const tasks = sprint.tasks || [];
	return mineOnly ? tasks.filter((t) => (t.members || []).some((m) => m.id === employeeId)) : tasks;
}

/** Done and total of a sprint's tasks, and the share as a whole percent. */
export function progressOf(tasks: ITask[]): { done: number; total: number; percent: number } {
	const total = tasks.length;
	const done = tasks.filter(isFinished).length;
	return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}
