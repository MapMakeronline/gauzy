import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CommandBus } from '@nestjs/cqrs';
import { In, IsNull } from 'typeorm';
import {
	ID,
	ITask,
	ITaskUpdateInput,
	ITaskWorkflowButton,
	ITaskWorkflowButtonApplyInput,
	ITaskWorkflowButtonInput,
	ITaskWorkflowButtonsQuery
} from '@gauzy/contracts';
import { RequestContext } from '../../core/context';
import { Task, TaskStatus } from '../../core/entities/internal';
import { OrganizationProjectService } from '../../organization-project/organization-project.service';
import { TaskUpdateCommand } from '../commands/task-update.command';
import { TaskWorkflowButton } from './task-workflow-button.entity';
import { TypeOrmTaskWorkflowButtonRepository } from './repository/type-orm-task-workflow-button.repository';

/** The people a button hands a task to, from their JSON text. */
export function assigneesOf(json?: string | null): ID[] {
	try {
		const ids = JSON.parse(json || '[]');
		return Array.isArray(ids) ? ids.filter((id) => typeof id === 'string') : [];
	} catch {
		return [];
	}
}

/** The task's people after a button: replaced by the button's, or the button's added to them. */
export function nextAssignees(current: ID[], button: Pick<ITaskWorkflowButton, 'assigneeIds' | 'replaceAssignees'>): ID[] | null {
	if (!button.assigneeIds.length) return null;
	return button.replaceAssignees ? [...new Set(button.assigneeIds)] : [...new Set([...current, ...button.assigneeIds])];
}

/** The buttons a task in a status shows: its project's and the organization-wide ones, in order. */
export function buttonsFor<T extends Pick<ITaskWorkflowButton, 'projectId' | 'fromStatusId' | 'position'>>(
	buttons: T[],
	statusId: ID | null | undefined,
	projectId: ID | null | undefined
): T[] {
	return buttons
		.filter((b) => b.fromStatusId === statusId && (!b.projectId || b.projectId === projectId))
		.sort((a, b) => a.position - b.position);
}

/**
 * Workflow buttons, as in Hubstaff Tasks: set up per status (and project), applied to a task in one click. A click
 * runs the platform's task update, so everything that follows a change of status (notifications, recurring tasks,
 * automations) follows it too.
 */
@Injectable()
export class TaskWorkflowButtonService {
	constructor(
		private readonly buttons: TypeOrmTaskWorkflowButtonRepository,
		private readonly projects: OrganizationProjectService,
		private readonly commandBus: CommandBus
	) {}

	private tenantId(input?: { tenantId?: ID }): ID {
		return RequestContext.currentTenantId() || input?.tenantId;
	}

	private toButton(row: TaskWorkflowButton): ITaskWorkflowButton {
		return {
			id: row.id,
			organizationId: row.organizationId,
			tenantId: row.tenantId,
			projectId: row.projectId ?? null,
			fromStatusId: row.fromStatusId,
			label: row.label,
			toStatusId: row.toStatusId,
			assigneeIds: assigneesOf(row.assigneeIds),
			replaceAssignees: row.replaceAssignees,
			position: row.position
		};
	}

	/** The buttons of an organization, one project's (with the organization-wide ones), or one status's. */
	async find(query: ITaskWorkflowButtonsQuery): Promise<ITaskWorkflowButton[]> {
		const tenantId = this.tenantId(query);
		const where: Record<string, unknown>[] = query.projectId
			? [
					{ tenantId, organizationId: query.organizationId, projectId: query.projectId },
					{ tenantId, organizationId: query.organizationId, projectId: IsNull() }
			  ]
			: [{ tenantId, organizationId: query.organizationId }];
		if (query.fromStatusId) for (const w of where) w['fromStatusId'] = query.fromStatusId;
		const rows = await this.buttons.find({ where: where as any, order: { position: 'ASC', createdAt: 'ASC' } });
		return rows.map((row) => this.toButton(row));
	}

	private async assertStatuses(ids: ID[], tenantId: ID): Promise<void> {
		const found = await this.buttons.manager
			.getRepository(TaskStatus)
			.count({ where: { id: In([...new Set(ids)]), tenantId } as any });
		if (found !== new Set(ids).size) throw new BadRequestException('Unknown status');
	}

	async create(input: ITaskWorkflowButtonInput): Promise<ITaskWorkflowButton> {
		const tenantId = this.tenantId(input);
		const label = (input.label || '').trim();
		if (!label) throw new BadRequestException('A button needs a label');
		if (input.fromStatusId === input.toStatusId) throw new BadRequestException('A button moves a task to another status');
		await this.assertStatuses([input.fromStatusId, input.toStatusId], tenantId);
		const row = await this.buttons.save(
			this.buttons.create({
				organizationId: input.organizationId,
				tenantId,
				projectId: input.projectId ?? null,
				fromStatusId: input.fromStatusId,
				label: label.slice(0, 60),
				toStatusId: input.toStatusId,
				assigneeIds: JSON.stringify([...new Set(input.assigneeIds || [])]),
				replaceAssignees: !!input.replaceAssignees,
				position: input.position ?? 0
			})
		);
		return this.toButton(row);
	}

	async update(id: ID, input: Partial<ITaskWorkflowButtonInput> & { organizationId: ID }): Promise<ITaskWorkflowButton> {
		const tenantId = this.tenantId(input);
		const row = await this.buttons.findOne({ where: { id, tenantId, organizationId: input.organizationId } });
		if (!row) throw new NotFoundException('Button not found');
		if (input.label !== undefined) {
			const label = input.label.trim();
			if (!label) throw new BadRequestException('A button needs a label');
			row.label = label.slice(0, 60);
		}
		if (input.fromStatusId !== undefined) row.fromStatusId = input.fromStatusId;
		if (input.toStatusId !== undefined) row.toStatusId = input.toStatusId;
		if (row.fromStatusId === row.toStatusId) throw new BadRequestException('A button moves a task to another status');
		await this.assertStatuses([row.fromStatusId, row.toStatusId], tenantId);
		if (input.assigneeIds !== undefined) row.assigneeIds = JSON.stringify([...new Set(input.assigneeIds)]);
		if (input.replaceAssignees !== undefined) row.replaceAssignees = !!input.replaceAssignees;
		if (input.position !== undefined) row.position = input.position;
		if (input.projectId !== undefined) row.projectId = input.projectId;
		return this.toButton(await this.buttons.save(row));
	}

	async remove(id: ID, input: { organizationId: ID; tenantId?: ID }): Promise<void> {
		const result = await this.buttons.delete({ id, tenantId: this.tenantId(input), organizationId: input.organizationId });
		if (!result.affected) throw new NotFoundException('Button not found');
	}

	/**
	 * Applies a button to a task: the task must be in the button's status and visible to the caller; it moves to the
	 * button's status and, when the button names people, is handed to them, through the platform's task update.
	 */
	async apply(id: ID, input: ITaskWorkflowButtonApplyInput): Promise<ITask> {
		const tenantId = this.tenantId(input);
		const { organizationId, taskId } = input;
		const row = await this.buttons.findOne({ where: { id, tenantId, organizationId } });
		if (!row) throw new NotFoundException('Button not found');
		const button = this.toButton(row);

		const task = await this.buttons.manager.getRepository(Task).findOne({
			where: { id: taskId, tenantId, organizationId },
			relations: { members: true }
		});
		if (!task || (task.projectId && (await this.projects.hiddenProjectIds()).includes(task.projectId))) {
			throw new NotFoundException('Task not found');
		}
		if (button.projectId && button.projectId !== task.projectId) throw new BadRequestException('The button is for another project');
		if (task.taskStatusId !== button.fromStatusId) throw new BadRequestException('The task is no longer in the button’s status');

		const target = await this.buttons.manager.getRepository(TaskStatus).findOne({ where: { id: button.toStatusId, tenantId } as any });
		if (!target) throw new BadRequestException('Unknown status');

		const update: Partial<ITaskUpdateInput> = { taskStatusId: target.id, status: (target.value || target.name) as any };
		const members = nextAssignees((task.members || []).map((m) => m.id), button);
		if (members) update.members = members.map((memberId) => ({ id: memberId })) as any;
		return this.commandBus.execute(new TaskUpdateCommand(task.id, update as ITaskUpdateInput));
	}
}
