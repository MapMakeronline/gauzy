import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { RolePermissionModule } from '../../role-permission/role-permission.module';
import { TaskChecklistItem } from './task-checklist-item.entity';
import { TaskChecklistController } from './task-checklist.controller';
import { TaskChecklistService } from './task-checklist.service';
import { TypeOrmTaskChecklistItemRepository } from './repository/type-orm-task-checklist-item.repository';
import { MikroOrmTaskChecklistItemRepository } from './repository/mikro-orm-task-checklist-item.repository';

/** Task checklists, as in Hubstaff Tasks: lines ticked off inside a task. */
@Module({
	imports: [
		TypeOrmModule.forFeature([TaskChecklistItem]),
		MikroOrmModule.forFeature([TaskChecklistItem]),
		RolePermissionModule
	],
	controllers: [TaskChecklistController],
	providers: [TaskChecklistService, TypeOrmTaskChecklistItemRepository, MikroOrmTaskChecklistItemRepository],
	exports: [TaskChecklistService]
})
export class TaskChecklistModule {}
