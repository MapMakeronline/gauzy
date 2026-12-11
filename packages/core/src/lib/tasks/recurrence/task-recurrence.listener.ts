import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Subscription } from 'rxjs';
import { ITaskUpdateInput } from '@gauzy/contracts';
import { EventBus } from '../../event-bus/event-bus';
import { TaskEvent } from '../../event-bus/events/task.event';
import { TaskRecurrenceService } from './task-recurrence.service';

/** Whether a task change touched its status: only a status change can finish a task. */
export function changedStatus(input?: Partial<ITaskUpdateInput>): boolean {
	return !!input && ('status' in input || 'taskStatusId' in input || 'taskStatus' in input);
}

/**
 * Hears every task change (an edit, a move on a board, a status picked from a menu: all go through the update
 * command, which publishes a `TaskEvent`) and, when a recurring task was finished, has the next one created. The
 * handler starts inside the change's request, so the new task is created in its tenant and organization.
 */
@Injectable()
export class TaskRecurrenceListener implements OnModuleInit, OnModuleDestroy {
	private readonly logger = new Logger(TaskRecurrenceListener.name);
	private subscription?: Subscription;

	constructor(
		private readonly recurrences: TaskRecurrenceService,
		@Optional() private readonly eventBus?: EventBus
	) {}

	onModuleInit(): void {
		this.subscription = this.eventBus?.ofType(TaskEvent).subscribe((event) => void this.onTaskEvent(event));
	}

	onModuleDestroy(): void {
		this.subscription?.unsubscribe();
	}

	async onTaskEvent(event: TaskEvent): Promise<void> {
		const task = event.entity;
		if (event.type !== 'updated' || !task?.id || !task.tenantId) return;
		if (!changedStatus(event.input as Partial<ITaskUpdateInput>)) return;
		try {
			await this.recurrences.rollOver(task.id, task.tenantId);
		} catch (error) {
			this.logger.error(`Recurring task ${task.id}: the next task was not created`, error as Error);
		}
	}
}
