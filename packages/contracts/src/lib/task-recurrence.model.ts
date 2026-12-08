import { ID, IBasePerTenantAndOrganizationEntityModel } from './base-entity.model';
import { ITask } from './task.model';

/** How often a recurring task comes back. */
export enum TaskRecurrenceFrequencyEnum {
	DAILY = 'daily',
	WEEKLY = 'weekly',
	MONTHLY = 'monthly'
}

/** The rule a recurring task comes back by: every `interval` days, weeks or months. */
export interface ITaskRecurrenceRule {
	frequency: TaskRecurrenceFrequencyEnum;
	/** Every how many days, weeks or months; 1 by default. */
	interval: number;
	/** Weekly: the day of the week the next task is due, 0 (Sunday) to 6 (Saturday); unset keeps the task's own. */
	weekday?: number | null;
	/** Monthly: the day of the month the next task is due, 1 to 31 (the last day in a shorter month). */
	monthDay?: number | null;
	/** No task comes back after this date. */
	endsOn?: Date | null;
}

/**
 * A recurring task, as in Hubstaff Tasks: when the task is finished, the next one is created, due on the next date
 * of the rule, and the rule moves to it.
 */
export interface ITaskRecurrence extends IBasePerTenantAndOrganizationEntityModel, ITaskRecurrenceRule {
	task?: ITask;
	taskId: ID;
	/** How many tasks the rule has created so far. */
	occurrences: number;
	/** The last task whose finishing created the next one: finishing it again creates no second one. */
	lastRolledTaskId?: ID | null;
}

export interface ITaskRecurrenceSaveInput extends IBasePerTenantAndOrganizationEntityModel, ITaskRecurrenceRule {
	taskId: ID;
}

export interface ITaskRecurrenceFindInput extends IBasePerTenantAndOrganizationEntityModel {
	taskId: ID;
}
