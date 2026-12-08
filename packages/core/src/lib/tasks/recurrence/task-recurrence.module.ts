import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { RolePermissionModule } from '../../role-permission/role-permission.module';
import { TaskRecurrence } from './task-recurrence.entity';
import { TaskRecurrenceController } from './task-recurrence.controller';
import { TaskRecurrenceListener } from './task-recurrence.listener';
import { TaskRecurrenceService } from './task-recurrence.service';
import { TypeOrmTaskRecurrenceRepository } from './repository/type-orm-task-recurrence.repository';
import { MikroOrmTaskRecurrenceRepository } from './repository/mikro-orm-task-recurrence.repository';

/**
 * Recurring tasks, as in Hubstaff Tasks: finishing one creates the next, due on the rule's next date. The command bus
 * creates it, as any new task is created (its number, project and event), through the task module's create handler.
 */
@Module({
	imports: [
		TypeOrmModule.forFeature([TaskRecurrence]),
		MikroOrmModule.forFeature([TaskRecurrence]),
		RolePermissionModule,
		CqrsModule
	],
	controllers: [TaskRecurrenceController],
	providers: [
		TaskRecurrenceService,
		TaskRecurrenceListener,
		TypeOrmTaskRecurrenceRepository,
		MikroOrmTaskRecurrenceRepository
	],
	exports: [TaskRecurrenceService]
})
export class TaskRecurrenceModule {}
