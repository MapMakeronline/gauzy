import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { EmployeeNotificationModule } from '../../employee-notification/employee-notification.module';
import { RolePermissionModule } from '../../role-permission/role-permission.module';
import { TaskCompletionNotice } from './task-completion-notice.entity';
import { TaskCompletedNotifyController } from './task-completed-notify.controller';
import { TaskCompletedNotifyListener } from './task-completed-notify.listener';
import { TaskCompletedNotifyService } from './task-completed-notify.service';
import { TypeOrmTaskCompletionNoticeRepository } from './repository/type-orm-task-completion-notice.repository';
import { MikroOrmTaskCompletionNoticeRepository } from './repository/mikro-orm-task-completion-notice.repository';

/**
 * Tells project managers when a task of their project is finished (a task with no project: its other assignees), in
 * the Gauzy inbox and on their phone through ntfy. Off with GAUZY_TASK_COMPLETED_NOTIFY_ENABLED=false.
 */
@Module({
	imports: [
		TypeOrmModule.forFeature([TaskCompletionNotice]),
		MikroOrmModule.forFeature([TaskCompletionNotice]),
		EmployeeNotificationModule,
		// The controller's guards read the caller's role permissions.
		RolePermissionModule
	],
	controllers: [TaskCompletedNotifyController],
	providers: [
		TaskCompletedNotifyService,
		TaskCompletedNotifyListener,
		TypeOrmTaskCompletionNoticeRepository,
		MikroOrmTaskCompletionNoticeRepository
	]
})
export class TaskCompletedNotifyModule {}
