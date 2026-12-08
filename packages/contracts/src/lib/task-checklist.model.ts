import { ID, IBasePerTenantAndOrganizationEntityModel } from './base-entity.model';
import { IEmployee } from './employee.model';
import { ITask } from './task.model';

/**
 * One item of a task's checklist, as in Hubstaff Tasks: a line that is ticked off, optionally for one person by
 * a date. Lighter than a subtask: it has no status, number or board card of its own.
 */
export interface ITaskChecklistItem extends IBasePerTenantAndOrganizationEntityModel {
	title: string;
	isDone: boolean;
	/** The order in the task's checklist, from 0. */
	position: number;
	doneAt?: Date | null;
	dueDate?: Date | null;
	task?: ITask;
	taskId: ID;
	assignee?: IEmployee | null;
	assigneeId?: ID | null;
}

export interface ITaskChecklistItemCreateInput extends IBasePerTenantAndOrganizationEntityModel {
	taskId: ID;
	title: string;
	assigneeId?: ID | null;
	dueDate?: Date | null;
}

export interface ITaskChecklistItemUpdateInput extends IBasePerTenantAndOrganizationEntityModel {
	title?: string;
	isDone?: boolean;
	position?: number;
	assigneeId?: ID | null;
	dueDate?: Date | null;
}

export interface ITaskChecklistFindInput extends IBasePerTenantAndOrganizationEntityModel {
	taskId: ID;
}
