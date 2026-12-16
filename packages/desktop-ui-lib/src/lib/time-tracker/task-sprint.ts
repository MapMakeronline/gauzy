import { IOrganizationSprint } from '@gauzy/contracts';

/** What the timer needs of a task to say which sprint it is in. */
export interface ITaskWithSprint {
	organizationSprintId?: string | null;
	organizationSprint?: Pick<IOrganizationSprint, 'name'> | null;
}

/**
 * GARD: the name of the sprint a task is in, `null` for a task without one (the backlog).
 *
 * The sprint is the task's own (`task.organizationSprint`, read with the task), whether it is a sprint of the
 * organization or of a project.
 */
export function sprintNameOf(task: ITaskWithSprint | null | undefined): string | null {
	const name = task?.organizationSprint?.name;
	return typeof name === 'string' && name.trim() ? name.trim() : null;
}

/**
 * GARD: whether the task is known to be in no sprint. A task that names a sprint (`organizationSprintId`) read
 * without it (a task just added, an answer without the relation) is not "without a sprint": its sprint is not
 * known here, and nothing is said about it.
 */
export function isWithoutSprint(task: ITaskWithSprint | null | undefined): boolean {
	return !!task && !sprintNameOf(task) && !task.organizationSprintId;
}
