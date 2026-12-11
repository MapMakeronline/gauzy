import { Injectable, NotFoundException } from '@nestjs/common';
import {
	ID,
	ITaskChecklistFindInput,
	ITaskChecklistItem,
	ITaskChecklistItemCreateInput,
	ITaskChecklistItemUpdateInput
} from '@gauzy/contracts';
import { RequestContext } from '../../core/context';
import { Task } from '../../core/entities/internal';
import { TaskChecklistItem } from './task-checklist-item.entity';
import { TypeOrmTaskChecklistItemRepository } from './repository/type-orm-task-checklist-item.repository';

/** The checklists of tasks: read, add, tick off, rename, reorder and remove items, inside the caller's tenant. */
@Injectable()
export class TaskChecklistService {
	constructor(private readonly repository: TypeOrmTaskChecklistItemRepository) {}

	private tenantId(input?: { tenantId?: ID }): ID {
		return RequestContext.currentTenantId() || input?.tenantId;
	}

	/** A task's checklist, in its order, each item with the person it is for. */
	async findByTask(input: ITaskChecklistFindInput): Promise<ITaskChecklistItem[]> {
		const tenantId = this.tenantId(input);
		return this.repository.find({
			where: { tenantId, organizationId: input.organizationId, taskId: input.taskId },
			relations: { assignee: { user: true } },
			order: { position: 'ASC', createdAt: 'ASC' }
		});
	}

	/** Adds an item at the end of the task's checklist. */
	async create(input: ITaskChecklistItemCreateInput): Promise<ITaskChecklistItem> {
		const tenantId = this.tenantId(input);
		const { organizationId, taskId } = input;
		const task = await this.repository.manager
			.getRepository(Task)
			.findOne({ where: { id: taskId, tenantId, organizationId }, select: { id: true } });
		if (!task) throw new NotFoundException('Task not found');

		const position = await this.repository.count({ where: { tenantId, organizationId, taskId } });
		const item = this.repository.create({
			title: input.title.trim(),
			taskId,
			assigneeId: input.assigneeId ?? null,
			dueDate: input.dueDate ?? null,
			isDone: false,
			position,
			organizationId,
			tenantId
		});
		return this.repository.save(item);
	}

	/** Changes an item: ticking it off stamps when, unticking clears it. */
	async update(id: ID, input: ITaskChecklistItemUpdateInput): Promise<ITaskChecklistItem> {
		const tenantId = this.tenantId(input);
		const item = await this.repository.findOne({ where: { id, tenantId, organizationId: input.organizationId } });
		if (!item) throw new NotFoundException('Checklist item not found');

		if (input.title !== undefined) item.title = input.title.trim();
		if (input.position !== undefined) item.position = input.position;
		if (input.assigneeId !== undefined) item.assigneeId = input.assigneeId;
		if (input.dueDate !== undefined) item.dueDate = input.dueDate;
		if (input.isDone !== undefined && input.isDone !== item.isDone) {
			item.isDone = input.isDone;
			item.doneAt = input.isDone ? new Date() : null;
		}
		return this.repository.save(item);
	}

	/** Removes an item. */
	async delete(id: ID, input: { organizationId: ID; tenantId?: ID }): Promise<void> {
		const tenantId = this.tenantId(input);
		const result = await this.repository.delete({ id, tenantId, organizationId: input.organizationId });
		if (!result.affected) throw new NotFoundException('Checklist item not found');
	}
}
