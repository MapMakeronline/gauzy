import { ID, IBasePerTenantAndOrganizationEntityModel } from './base-entity.model';

/**
 * A workflow button, as Hubstaff Tasks' workflow buttons: shown on a task in a given status, one click moves it to
 * another status and, optionally, hands it to given people (e.g. "Ready for review": to In review, to Ewa).
 */
export interface ITaskWorkflowButton extends IBasePerTenantAndOrganizationEntityModel {
	/** The project it belongs to; none: every project of the organization. */
	projectId?: ID | null;
	/** The status a task is in when the button shows. */
	fromStatusId: ID;
	label: string;
	/** The status the button moves the task to. */
	toStatusId: ID;
	/** The people the task is handed to; none: its people stay. */
	assigneeIds: ID[];
	/** Whether the people above replace the task's people (true) or join them. */
	replaceAssignees: boolean;
	position: number;
}

export interface ITaskWorkflowButtonInput extends IBasePerTenantAndOrganizationEntityModel {
	projectId?: ID | null;
	fromStatusId: ID;
	label: string;
	toStatusId: ID;
	assigneeIds?: ID[];
	replaceAssignees?: boolean;
	position?: number;
}

export interface ITaskWorkflowButtonsQuery extends IBasePerTenantAndOrganizationEntityModel {
	projectId?: ID;
	fromStatusId?: ID;
}

export interface ITaskWorkflowButtonApplyInput extends IBasePerTenantAndOrganizationEntityModel {
	taskId: ID;
}
