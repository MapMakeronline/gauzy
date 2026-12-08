import { Injectable, Logger } from '@nestjs/common';
import {
	BaseEntityEnum,
	EmployeeNotificationTypeEnum,
	ID,
	IPhoneNotificationSetup,
	NotificationActionTypeEnum,
	TaskStatusEnum
} from '@gauzy/contracts';
import { RequestContext } from '../../core/context';
import { Employee, OrganizationProjectEmployee, Task } from '../../core/entities/internal';
import { EmployeeNotificationService } from '../../employee-notification/employee-notification.service';
import { TypeOrmTaskCompletionNoticeRepository } from './repository/type-orm-task-completion-notice.repository';
import { INtfyConfig, employeeTopic, ntfyConfig, phoneSetup, publishToNtfy } from './ntfy';

const FINISHED = new Set<string>([TaskStatusEnum.DONE, TaskStatusEnum.COMPLETED, TaskStatusEnum.CANCELLED]);

/** Whether a task is finished: its status record says done, or its status is done, completed or cancelled. */
export function isCompletedTask(task: { status?: string; taskStatus?: { isDone?: boolean; name?: string } | null }): boolean {
	if (task.taskStatus?.isDone) return true;
	return FINISHED.has(String(task.status || task.taskStatus?.name || '').trim().toLowerCase());
}

/**
 * Who hears that a task was finished: its project's managers; a task with no project, its other assignees. Never the
 * person who finished it.
 */
export function completionReceivers(
	hasProject: boolean,
	managerIds: ID[],
	assigneeIds: ID[],
	actorEmployeeId: ID | null
): ID[] {
	const pool = hasProject ? managerIds : assigneeIds;
	return [...new Set(pool.filter((id) => !!id && String(id) !== String(actorEmployeeId ?? '')))];
}

/** Whether task-completion notices are on: unless `GAUZY_TASK_COMPLETED_NOTIFY_ENABLED` is `false`. */
export function isTaskCompletedNotifyEnabled(env: Record<string, string | undefined> = process.env): boolean {
	return env['GAUZY_TASK_COMPLETED_NOTIFY_ENABLED'] !== 'false';
}

/**
 * Tells a project's managers that one of its tasks was finished (or, for a task with no project, its other
 * assignees): in the Gauzy inbox, by e-mail and push as each receiver's preferences say, and on their phone through
 * ntfy when it is set up. Once per completion: reopening and finishing the task again tells them again.
 */
@Injectable()
export class TaskCompletedNotifyService {
	private readonly logger = new Logger(TaskCompletedNotifyService.name);
	private readonly ntfy: INtfyConfig | null = ntfyConfig();

	constructor(
		private readonly notices: TypeOrmTaskCompletionNoticeRepository,
		private readonly notifications: EmployeeNotificationService
	) {}

	/** What the signed-in employee needs to get these notices on their phone. */
	phoneSetup(): IPhoneNotificationSetup {
		const tenantId = RequestContext.currentTenantId();
		const employeeId = RequestContext.currentEmployeeId() ?? RequestContext.currentUser()?.employeeId ?? null;
		return phoneSetup(this.ntfy, tenantId, employeeId);
	}

	/** After a task's status changed. Returns who was told. */
	async onStatusChanged(taskId: ID, tenantId: ID): Promise<ID[]> {
		const manager = this.notices.manager;
		const task = await manager.getRepository(Task).findOne({
			where: { id: taskId, tenantId },
			relations: { taskStatus: true, members: { user: true }, project: true }
		});
		if (!task) return [];

		if (!isCompletedTask(task as any)) {
			// Reopened: the next completion is news again.
			await this.notices.delete({ taskId, tenantId });
			return [];
		}

		// The claim: the first change that finds the task finished announces it, any later one does not.
		const claimed = await this.claim(task.id, tenantId, task.organizationId);
		if (!claimed) return [];

		const actorEmployeeId = RequestContext.currentEmployeeId() ?? RequestContext.currentUser()?.employeeId ?? null;
		let managerIds: ID[] = [];
		if (task.projectId) {
			const managers = await manager.getRepository(OrganizationProjectEmployee).find({
				where: { tenantId, organizationProjectId: task.projectId, isManager: true },
				select: { id: true, employeeId: true }
			});
			managerIds = managers.map((m) => m.employeeId);
		}
		const receivers = completionReceivers(
			!!task.projectId,
			managerIds,
			(task.members || []).map((m) => m.id),
			actorEmployeeId
		);
		if (!receivers.length) return [];

		const actorName = await this.actorName(actorEmployeeId, tenantId);
		const key = (task as any).taskNumber || (task.prefix && task.number ? `${task.prefix}-${task.number}` : '');
		const label = [key, task.title].filter(Boolean).join(' ');
		const message = task.project
			? `${actorName} ukończył(a) zadanie ${label} w projekcie ${task.project.name}.`
			: `${actorName} ukończył(a) zadanie ${label}.`;

		for (const receiverEmployeeId of receivers) {
			this.notifications.publishNotificationEvent(
				{
					entity: BaseEntityEnum.Task,
					entityId: task.id,
					type: EmployeeNotificationTypeEnum.TASK_UPDATE,
					receiverEmployeeId,
					...(actorEmployeeId ? { sentByEmployeeId: actorEmployeeId } : {}),
					organizationId: task.organizationId,
					tenantId,
					message
				},
				NotificationActionTypeEnum.Updated,
				task.title,
				actorName
			);
		}
		await this.toPhones(receivers, tenantId, { taskId: task.id, label, message });
		return receivers;
	}

	/** Records the announcement; false when this completion was already announced. */
	private async claim(taskId: ID, tenantId: ID, organizationId: ID): Promise<boolean> {
		try {
			await this.notices.insert({ taskId, tenantId, organizationId });
			return true;
		} catch {
			// The unique task id: another change announced it first.
			return false;
		}
	}

	private async actorName(employeeId: ID | null, tenantId: ID): Promise<string> {
		const user = RequestContext.currentUser();
		const fromUser = user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(' ');
		if (fromUser) return fromUser;
		if (!employeeId) return 'Ktoś';
		const employee = await this.notices.manager
			.getRepository(Employee)
			.findOne({ where: { id: employeeId, tenantId }, relations: { user: true } });
		return employee?.user?.name || [employee?.user?.firstName, employee?.user?.lastName].filter(Boolean).join(' ') || 'Ktoś';
	}

	/** Each receiver's phone, through ntfy, when it is set up. A failure is only logged. */
	private async toPhones(receivers: ID[], tenantId: ID, notice: { taskId: ID; label: string; message: string }) {
		const config = this.ntfy;
		if (!config) return;
		const base = (process.env['CLIENT_BASE_URL'] || '').replace(/\/+$/, '');
		const click = base ? `${base}/#/pages/tasks/view/${notice.taskId}` : undefined;
		await Promise.all(
			receivers.map((employeeId) =>
				publishToNtfy(config, employeeTopic(config.secret, tenantId, employeeId), {
					title: `Ukończono: ${notice.label}`.slice(0, 250),
					message: notice.message,
					...(click ? { click } : {}),
					tags: ['white_check_mark']
				}).catch((error) =>
					this.logger.warn(`Phone notification to employee ${employeeId} failed: ${(error as Error)?.message}`)
				)
			)
		);
	}
}

