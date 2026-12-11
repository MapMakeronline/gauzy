import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { RolePermissionModule } from '../../role-permission/role-permission.module';
import { OrganizationProjectModule } from '../../organization-project/organization-project.module';
import { TaskDocumentLink } from './task-document-link.entity';
import { TaskDocumentLinkController, TaskOverviewController } from './task-overview.controller';
import { TaskOverviewService } from './task-overview.service';
import { TypeOrmTaskDocumentLinkRepository } from './repository/type-orm-task-document-link.repository';
import { MikroOrmTaskDocumentLinkRepository } from './repository/mikro-orm-task-document-link.repository';

/** The task overview page and the document links of tasks. */
@Module({
	imports: [
		TypeOrmModule.forFeature([TaskDocumentLink]),
		MikroOrmModule.forFeature([TaskDocumentLink]),
		RolePermissionModule,
		OrganizationProjectModule
	],
	controllers: [TaskOverviewController, TaskDocumentLinkController],
	providers: [TaskOverviewService, TypeOrmTaskDocumentLinkRepository, MikroOrmTaskDocumentLinkRepository],
	exports: [TaskOverviewService]
})
export class TaskOverviewModule {}
