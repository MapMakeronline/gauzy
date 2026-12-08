import { ID, ITask, ITaskEpicSummary, TaskStatusEnum } from '@gauzy/contracts';

const FINISHED = new Set<string>([TaskStatusEnum.DONE, TaskStatusEnum.COMPLETED, TaskStatusEnum.CANCELLED]);

/** Whether a task counts as finished on an epic's progress: its status record says done, or its status is done-like. */
export function isEpicTaskFinished(task: Pick<ITask, 'status' | 'taskStatus'>): boolean {
	if (task.taskStatus?.isDone) return true;
	return FINISHED.has(String(task.status || task.taskStatus?.name || '').trim().toLowerCase());
}

/**
 * Summarises each epic from the tasks whose parent it is: counts, progress share and estimate sum, in the
 * order the epics come.
 */
export function summariseEpics(
	epics: ITask[],
	children: Pick<ITask, 'parentId' | 'status' | 'taskStatus' | 'estimate'>[]
): ITaskEpicSummary[] {
	const byParent = new Map<ID, typeof children>();
	for (const child of children) {
		if (!child.parentId) continue;
		const list = byParent.get(child.parentId) ?? [];
		list.push(child);
		byParent.set(child.parentId, list);
	}
	return epics.map((epic) => {
		const tasks = byParent.get(epic.id) ?? [];
		const done = tasks.filter(isEpicTaskFinished).length;
		const total = tasks.length;
		return {
			epic,
			total,
			done,
			open: total - done,
			percent: total ? Math.round((done / total) * 100) : 0,
			estimate: tasks.reduce((sum, task) => sum + (Number(task.estimate) || 0), 0)
		};
	});
}
