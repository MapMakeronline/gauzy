import { ID, IBasePerTenantAndOrganizationEntityModel } from './base-entity.model';

/** One question of the organization's stand-up, as Hubstaff Tasks' stand-ups ask them. */
export interface IStandupQuestion extends IBasePerTenantAndOrganizationEntityModel {
	text: string;
	/** An answer is required to send the update. */
	isRequired: boolean;
	/** An answer to this question flags the update as blocked (the "Anything blocking you?" question). */
	flagsBlocker: boolean;
	position: number;
}

export interface IStandupQuestionInput {
	text: string;
	isRequired?: boolean;
	flagsBlocker?: boolean;
}

export interface IStandupQuestionsSaveInput extends IBasePerTenantAndOrganizationEntityModel {
	questions: IStandupQuestionInput[];
}

/** One answer of an update: the question as it was asked, and what was said. */
export interface IStandupAnswer {
	questionId?: ID | null;
	question: string;
	answer: string;
	flagsBlocker?: boolean;
}

/** One person's stand-up update for one day. */
export interface IStandupUpdate extends IBasePerTenantAndOrganizationEntityModel {
	employeeId: ID;
	/** The day it is for, `YYYY-MM-DD`. */
	date: string;
	answers: IStandupAnswer[];
	/** Whether a blocker question was answered. */
	hasBlocker: boolean;
	/** The person's name, for the team list. */
	employeeName?: string;
}

export interface IStandupUpdateSaveInput extends IBasePerTenantAndOrganizationEntityModel {
	date: string;
	answers: { questionId?: ID | null; question?: string; answer: string }[];
}

export interface IStandupUpdatesQuery extends IBasePerTenantAndOrganizationEntityModel {
	date: string;
}
