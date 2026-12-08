import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { RolePermissionModule } from '../../role-permission/role-permission.module';
import { OrganizationProjectModule } from '../../organization-project/organization-project.module';
import { TaskWorkflowButton } from './task-workflow-button.entity';
import { TaskWorkflowButtonController } from './task-workflow-button.controller';
import { TaskWorkflowButtonService } from './task-workflow-button.service';
import { TypeOrmTaskWorkflowButtonRepository } from './repository/type-orm-task-workflow-button.repository';
import { MikroOrmTaskWorkflowButtonRepository } from './repository/mikro-orm-task-workflow-button.repository';

/** Workflow buttons, as in Hubstaff Tasks: one click moves a task to the next status and hands it on. */
@Module({
	imports: [
		TypeOrmModule.forFeature([TaskWorkflowButton]),
		MikroOrmModule.forFeature([TaskWorkflowButton]),
		RolePermissionModule,
		OrganizationProjectModule,
		CqrsModule
	],
	controllers: [TaskWorkflowButtonController],
	providers: [TaskWorkflowButtonService, TypeOrmTaskWorkflowButtonRepository, MikroOrmTaskWorkflowButtonRepository]
})
export class TaskWorkflowButtonModule {}
