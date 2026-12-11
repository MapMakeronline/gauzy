import { Injectable, Logger, OnModuleDestroy, OnModuleInit, Optional } from '@nestjs/common';
import { Subscription } from 'rxjs';
import { ITaskUpdateInput } from '@gauzy/contracts';
import { EventBus } from '../../event-bus/event-bus';
import { TaskEvent } from '../../event-bus/events/task.event';
import { TaskCompletedNotifyService, isTaskCompletedNotifyEnabled } from './task-completed-notify.service';

/** Whether a task change touched its status: only that can finish or reopen a task. */
export function statusChanged(input?: Partial<ITaskUpdateInput>): boolean {
	return !!input && ('status' in input || 'taskStatusId' in input || 'taskStatus' in input);
}

/**
 * Hears every task change (dialog, board, menu, API: all publish a `TaskEvent`) and, when a status changed, lets the
 * notifier decide whether a task was just finished. Starts inside the change's request, so the actor is known.
 */
@Injectable()
export class TaskCompletedNotifyListener implements OnModuleInit, OnModuleDestroy {
	private readonly logger = new Logger(TaskCompletedNotifyListener.name);
	private subscription?: Subscription;

	constructor(
		private readonly notifier: TaskCompletedNotifyService,
		@Optional() private readonly eventBus?: EventBus
	) {}

	onModuleInit(): void {
		if (!isTaskCompletedNotifyEnabled()) return;
		this.subscription = this.eventBus?.ofType(TaskEvent).subscribe((event) => void this.onTaskEvent(event));
	}

	onModuleDestroy(): void {
		this.subscription?.unsubscribe();
	}

	async onTaskEvent(event: TaskEvent): Promise<void> {
		const task = event.entity;
		if (event.type !== 'updated' || !task?.id || !task.tenantId) return;
		if (!statusChanged(event.input as Partial<ITaskUpdateInput>)) return;
		try {
			await this.notifier.onStatusChanged(task.id, task.tenantId);
		} catch (error) {
			this.logger.warn(`Completion of task ${task.id} was not announced: ${(error as Error)?.message}`);
		}
	}
}
