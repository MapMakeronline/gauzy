import { BadRequestException, Injectable, Logger, NotFoundException } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { IsNull, Not } from 'typeorm';
import {
	ID,
	ITask,
	ITaskCreateInput,
	ITaskRecurrence,
	ITaskRecurrenceFindInput,
	ITaskRecurrenceSaveInput,
	TaskStatusEnum
} from '@gauzy/contracts';
import { RequestContext } from '../../core/context';
import { Task } from '../../core/entities/internal';
import { TaskCreateCommand } from '../commands/task-create.command';
import { TypeOrmTaskRecurrenceRepository } from './repository/type-orm-task-recurrence.repository';
import { isValidRule, nextOccurrence } from './task-recurrence.utils';

const FINISHED = new Set<string>([TaskStatusEnum.DONE, TaskStatusEnum.COMPLETED, TaskStatusEnum.CANCELLED]);

/** Whether a task is finished: its status record says done, or its status is done, completed or cancelled. */
export function isRecurringTaskFinished(task: Pick<ITask, 'status' | 'taskStatus'>): boolean {
	if (task.taskStatus?.isDone) return true;
	return FINISHED.has(String(task.status || task.taskStatus?.name || '').trim().toLowerCase());
}

/**
 * The next task of a recurring one: the same work (title, description, project, parent, type, priority, size,
 * estimate, people, teams and labels), open again, due on the rule's next date. A start date keeps its distance from
 * the due date.
 */
export function nextTaskInput(task: Task, dueDate: Date): ITaskCreateInput {
	const startDate =
		task.startDate && task.dueDate
			? new Date(dueDate.getTime() - (new Date(task.dueDate).getTime() - new Date(task.startDate).getTime()))
			: undefined;
	return {
		title: task.title,
		description: task.description,
		projectId: task.projectId,
		parentId: task.parentId,
		issueType: task.issueType,
		priority: task.priority,
		size: task.size,
		taskPriorityId: task.taskPriorityId,
		taskSizeId: task.taskSizeId,
		estimate: task.estimate,
		members: (task.members || []).map(({ id }) => ({ id })),
		teams: (task.teams || []).map(({ id }) => ({ id })),
		tags: (task.tags || []).map(({ id }) => ({ id })),
		status: TaskStatusEnum.OPEN,
		dueDate,
		...(startDate ? { startDate } : {}),
		organizationId: task.organizationId,
		tenantId: task.tenantId
	} as ITaskCreateInput;
}

/**
 * Recurring tasks: the rule on a task, and the next task created when it is finished. The rule then moves to the new
 * task, so the series goes on from the task that is due.
 */
@Injectable()
export class TaskRecurrenceService {
	private readonly logger = new Logger(TaskRecurrenceService.name);

	constructor(
		private readonly repository: TypeOrmTaskRecurrenceRepository,
		private readonly commandBus: CommandBus
	) {}

	private tenantId(input?: { tenantId?: ID }): ID {
		return RequestContext.currentTenantId() || input?.tenantId;
	}

	/** A task's rule, if it recurs. */
	async findByTask(input: ITaskRecurrenceFindInput): Promise<ITaskRecurrence | null> {
		return this.repository.findOne({
			where: { tenantId: this.tenantId(input), organizationId: input.organizationId, taskId: input.taskId }
		});
	}

	/** Sets a task's rule, replacing the one it had. */
	async save(input: ITaskRecurrenceSaveInput): Promise<ITaskRecurrence> {
		if (!isValidRule(input)) throw new BadRequestException('Invalid recurrence rule');
		const tenantId = this.tenantId(input);
		const { organizationId, taskId } = input;
		const task = await this.repository.manager
			.getRepository(Task)
			.findOne({ where: { id: taskId, tenantId, organizationId }, select: { id: true } });
		if (!task) throw new NotFoundException('Task not found');

		const existing = await this.repository.findOne({ where: { tenantId, organizationId, taskId } });
		const rule = {
			frequency: input.frequency,
			interval: input.interval ?? 1,
			weekday: input.weekday ?? null,
			monthDay: input.monthDay ?? null,
			endsOn: input.endsOn ?? null
		};
		if (existing) {
			Object.assign(existing, rule);
			return this.repository.save(existing);
		}
		return this.repository.save(
			this.repository.create({ ...rule, taskId, occurrences: 0, organizationId, tenantId })
		);
	}

	/** Stops a task recurring. */
	async remove(input: ITaskRecurrenceFindInput): Promise<void> {
		await this.repository.delete({
			tenantId: this.tenantId(input),
			organizationId: input.organizationId,
			taskId: input.taskId
		});
	}

	/**
	 * After a task changed: when it recurs and is now finished, creates the next task and moves the rule to it. The
	 * rule is claimed for this task first, so finishing it twice (or two instances hearing the same change) creates one
	 * next task. Returns the next task, if one was created.
	 */
	async rollOver(taskId: ID, tenantId: ID): Promise<ITask | null> {
		const recurrence = await this.repository.findOne({ where: { taskId, tenantId } });
		if (!recurrence) return null;

		const task = await this.repository.manager.getRepository(Task).findOne({
			where: { id: taskId, tenantId },
			relations: { taskStatus: true, members: true, teams: true, tags: true }
		});
		if (!task || !isRecurringTaskFinished(task)) return null;

		const dueDate = nextOccurrence(recurrence, task.dueDate ? new Date(task.dueDate) : new Date());
		if (!dueDate) return null; // the series has ended

		// The claim: only the change that sets `lastRolledTaskId` to this task goes on. Two guarded updates (empty, or
		// another task) rather than one with an OR, so the criteria stay the ORM's and work on every database.
		const claimed =
			(await this.repository.update({ id: recurrence.id, lastRolledTaskId: IsNull() }, { lastRolledTaskId: taskId }))
				.affected ||
			(await this.repository.update({ id: recurrence.id, lastRolledTaskId: Not(taskId) }, { lastRolledTaskId: taskId }))
				.affected;
		const claim = { affected: claimed };
		if (!claim.affected) return null;

		try {
			const next: ITask = await this.commandBus.execute(new TaskCreateCommand(nextTaskInput(task, dueDate)));
			await this.repository.update(
				{ id: recurrence.id },
				{ taskId: next.id, occurrences: (recurrence.occurrences || 0) + 1 }
			);
			return next;
		} catch (error) {
			// Give the claim back, so finishing the task again tries again.
			await this.repository.update({ id: recurrence.id, lastRolledTaskId: taskId }, { lastRolledTaskId: null });
			this.logger.error(`The next task of recurring task ${taskId} could not be created`, error as Error);
			return null;
		}
	}
}
