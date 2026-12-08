import { BadRequestException, ForbiddenException, Injectable } from '@nestjs/common';
import {
	ID,
	IStandupAnswer,
	IStandupQuestion,
	IStandupQuestionsSaveInput,
	IStandupUpdate,
	IStandupUpdateSaveInput,
	IStandupUpdatesQuery
} from '@gauzy/contracts';
import { RequestContext } from '../core/context';
import { Employee } from '../core/entities/internal';
import { StandupUpdate } from './standup-update.entity';
import { TypeOrmStandupQuestionRepository } from './repository/type-orm-standup-question.repository';
import { TypeOrmStandupUpdateRepository } from './repository/type-orm-standup-update.repository';

/** Hubstaff's three questions, used until an organization sets its own. */
export const DEFAULT_STANDUP_QUESTIONS: Omit<IStandupQuestion, 'id' | 'position'>[] = [
	{ text: 'Co zrobiłeś(-aś) od ostatniego stand-upu?', isRequired: true, flagsBlocker: false },
	{ text: 'Co zrobisz dzisiaj?', isRequired: true, flagsBlocker: false },
	{ text: 'Czy coś Cię blokuje?', isRequired: false, flagsBlocker: true }
];

/** Whether a string is a calendar day, `YYYY-MM-DD`. */
export function isDay(value: string): boolean {
	if (!/^\d{4}-\d{2}-\d{2}$/.test(value || '')) return false;
	const date = new Date(`${value}T00:00:00Z`);
	return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Whether an answer to a blocker question says something (not "nie", "brak", "no", "none", "-"). */
export function reportsBlocker(answer: string): boolean {
	const text = (answer || '').trim().toLowerCase().replace(/[.!]+$/, '');
	return !!text && !['nie', 'brak', 'nic', 'no', 'none', 'nothing', '-', '—', 'n/a'].includes(text);
}

/**
 * Lines the answers up with the questions: each answer keeps the question's text as asked, so a later change of the
 * questions does not rewrite old updates. Required questions must be answered.
 */
export function answersFor(
	questions: Pick<IStandupQuestion, 'id' | 'text' | 'isRequired' | 'flagsBlocker'>[],
	given: IStandupUpdateSaveInput['answers']
): { answers: IStandupAnswer[]; hasBlocker: boolean } {
	const byId = new Map((given || []).filter((a) => a.questionId).map((a) => [a.questionId, a]));
	const answers: IStandupAnswer[] = questions.map((question, index) => {
		const answer = (byId.get(question.id) ?? given?.[index])?.answer?.trim() ?? '';
		if (question.isRequired && !answer) throw new BadRequestException(`Answer the question: ${question.text}`);
		if (answer.length > 5000) throw new BadRequestException('An answer is too long');
		return { questionId: question.id ?? null, question: question.text, answer, flagsBlocker: question.flagsBlocker };
	});
	const hasBlocker = answers.some((a) => a.flagsBlocker && reportsBlocker(a.answer));
	return { answers, hasBlocker };
}

/**
 * Stand-ups, as in Hubstaff Tasks: the organization's questions, and each person's update for a day, read by the
 * whole organization's members who may read tasks.
 */
@Injectable()
export class StandupService {
	constructor(
		private readonly questions: TypeOrmStandupQuestionRepository,
		private readonly updates: TypeOrmStandupUpdateRepository
	) {}

	private tenantId(input?: { tenantId?: ID }): ID {
		return RequestContext.currentTenantId() || input?.tenantId;
	}

	/** The organization's questions, in order; Hubstaff's three until it sets its own. */
	async findQuestions(input: { organizationId: ID; tenantId?: ID }): Promise<IStandupQuestion[]> {
		const tenantId = this.tenantId(input);
		const saved = await this.questions.find({
			where: { tenantId, organizationId: input.organizationId },
			order: { position: 'ASC' }
		});
		if (saved.length) return saved;
		return DEFAULT_STANDUP_QUESTIONS.map((q, position) => ({ ...q, position, id: null }));
	}

	/** Replaces the organization's questions. */
	async saveQuestions(input: IStandupQuestionsSaveInput): Promise<IStandupQuestion[]> {
		const tenantId = this.tenantId(input);
		const { organizationId } = input;
		const questions = (input.questions || [])
			.map((q) => ({ ...q, text: (q.text || '').trim() }))
			.filter((q) => q.text);
		if (!questions.length) throw new BadRequestException('A stand-up needs at least one question');
		if (questions.length > 10) throw new BadRequestException('A stand-up has at most ten questions');
		await this.questions.manager.transaction(async (manager) => {
			const repo = manager.getRepository(this.questions.target);
			await repo.delete({ tenantId, organizationId });
			await repo.save(
				questions.map((q, position) =>
					repo.create({
						text: q.text.slice(0, 500),
						isRequired: !!q.isRequired,
						flagsBlocker: !!q.flagsBlocker,
						position,
						organizationId,
						tenantId
					})
				)
			);
		});
		return this.findQuestions({ organizationId, tenantId });
	}

	/** Saves the signed-in person's update for a day (one per day: a second save replaces it). */
	async saveMine(input: IStandupUpdateSaveInput): Promise<IStandupUpdate> {
		const tenantId = this.tenantId(input);
		const { organizationId, date } = input;
		const employeeId = RequestContext.currentEmployeeId() ?? RequestContext.currentUser()?.employeeId;
		if (!employeeId) throw new ForbiddenException('Only an employee can send a stand-up update');
		if (!isDay(date)) throw new BadRequestException('The date must be YYYY-MM-DD');

		const { answers, hasBlocker } = answersFor(await this.findQuestions({ organizationId, tenantId }), input.answers);
		const existing = await this.updates.findOne({ where: { tenantId, organizationId, employeeId, date } });
		const row = existing ?? this.updates.create({ tenantId, organizationId, employeeId, date });
		row.answers = JSON.stringify(answers);
		row.hasBlocker = hasBlocker;
		const saved = await this.updates.save(row);
		return this.toUpdate(saved);
	}

	/** Everyone's updates for a day: blocked ones first, then by name. */
	async findForDay(query: IStandupUpdatesQuery): Promise<IStandupUpdate[]> {
		const tenantId = this.tenantId(query);
		if (!isDay(query.date)) throw new BadRequestException('The date must be YYYY-MM-DD');
		const rows = await this.updates.find({
			where: { tenantId, organizationId: query.organizationId, date: query.date },
			relations: { employee: { user: true } }
		});
		return rows
			.map((row) => this.toUpdate(row))
			.sort(
				(a, b) =>
					Number(b.hasBlocker) - Number(a.hasBlocker) || (a.employeeName || '').localeCompare(b.employeeName || '', 'pl')
			);
	}

	private toUpdate(row: StandupUpdate): IStandupUpdate {
		let answers: IStandupAnswer[] = [];
		try {
			answers = JSON.parse(row.answers || '[]');
		} catch {
			answers = [];
		}
		const user = (row.employee as Employee | undefined)?.user;
		return {
			id: row.id,
			employeeId: row.employeeId,
			date: row.date,
			answers,
			hasBlocker: row.hasBlocker,
			organizationId: row.organizationId,
			tenantId: row.tenantId,
			employeeName: user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(' ') || undefined
		};
	}
}
