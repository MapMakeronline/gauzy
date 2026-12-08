import { Injectable } from '@nestjs/common';
import { In } from 'typeorm';
import { ITaskEpicsFindInput, ITaskEpicSummary, TaskTypeEnum } from '@gauzy/contracts';
import { RequestContext } from '../../core/context';
import { OrganizationProjectService } from '../../organization-project/organization-project.service';
import { TypeOrmTaskRepository } from '../repository/type-orm-task.repository';
import { summariseEpics } from './task-epics.utils';

/**
 * The organization's epics with their progress, for the Epics page (Hubstaff Tasks has one). An epic is a task
 * of the epic type; its tasks are the tasks whose parent it is, in any project.
 */
@Injectable()
export class TaskEpicsService {
	constructor(
		private readonly typeOrmTaskRepository: TypeOrmTaskRepository,
		private readonly projects: OrganizationProjectService
	) {}

	async findEpics(input: ITaskEpicsFindInput): Promise<ITaskEpicSummary[]> {
		const tenantId = RequestContext.currentTenantId() || input.tenantId;
		const { organizationId, projectId } = input;

		let epics = await this.typeOrmTaskRepository.find({
			where: {
				tenantId,
				organizationId,
				issueType: TaskTypeEnum.EPIC,
				...(projectId ? { projectId } : {})
			},
			relations: { project: true, members: { user: true }, taskStatus: true },
			order: { createdAt: 'DESC' }
		});
		// Private projects the caller does not belong to stay out, as on every task list of the platform.
		const hidden = new Set(await this.projects.hiddenProjectIds());
		const visible = (task: { projectId?: string | null }) => !task.projectId || !hidden.has(task.projectId);
		epics = epics.filter(visible);
		if (!epics.length) return [];

		const children = await this.typeOrmTaskRepository.find({
			select: { id: true, parentId: true, projectId: true, status: true, estimate: true, taskStatus: { id: true, name: true, isDone: true } },
			where: { tenantId, organizationId, parentId: In(epics.map((epic) => epic.id)) },
			relations: { taskStatus: true }
		});

		return summariseEpics(epics, children.filter(visible));
	}
}
