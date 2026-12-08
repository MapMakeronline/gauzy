import { ID, IBasePerTenantAndOrganizationEntityModel } from './base-entity.model';
import { ITask } from './task.model';

/** Which epics to summarise: the organization's, optionally one project's. */
export interface ITaskEpicsFindInput extends IBasePerTenantAndOrganizationEntityModel {
	projectId?: ID;
}

/**
 * An epic as Hubstaff Tasks shows it on its Epics page: the epic task, how many of its tasks are finished and
 * open, a progress share and the sum of their estimates. Its tasks are the tasks whose parent it is.
 */
export interface ITaskEpicSummary {
	epic: ITask;
	/** All the epic's tasks. */
	total: number;
	/** Those in a done, completed or cancelled status. */
	done: number;
	/** The rest. */
	open: number;
	/** `done / total` as a whole percent, 0 when the epic has no task. */
	percent: number;
	/** The sum of the tasks' estimates, in seconds. */
	estimate: number;
}
