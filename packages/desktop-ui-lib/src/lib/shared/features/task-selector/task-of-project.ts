import { ITask } from '@gauzy/contracts';

/**
 * GARD: whether a task may be tracked together with a project.
 *
 * A time entry names a project and a task, and the server takes the pair as sent: nothing there checks that the
 * task belongs to the project. The timer lists, under a project, only that project's tasks, so a pair of two
 * different projects is never what the employee chose: it was left over by a change of the project.
 *
 * - no task, or no project: nothing to compare (without a project the list offers every task of the employee, and
 *   the server takes the project from the task);
 * - a task whose project is not known yet (a selection known only by its id, still being read): not refused here;
 * - otherwise the task's project must be the project. A task without a project does not go with a project.
 */
export function isTaskOfProject(
	task: (Pick<ITask, 'projectId'> & { project?: { id?: string } | null }) | null | undefined,
	projectId: string | null | undefined
): boolean {
	if (!task || !projectId) {
		return true;
	}
	const taskProjectId = task.projectId !== undefined ? task.projectId : task.project?.id;
	if (taskProjectId === undefined) {
		return true;
	}
	return taskProjectId === projectId;
}
