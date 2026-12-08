import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ID, ITaskDocumentLink, ITaskOverview, PermissionsEnum } from '@gauzy/contracts';
import { Permissions } from '../../shared/decorators';
import { PermissionGuard, TenantPermissionGuard } from '../../shared/guards';
import { UseValidationPipe, UUIDValidationPipe } from '../../shared/pipes';
import { TenantOrganizationBaseDTO } from '../../core/dto';
import { TaskOverviewService } from './task-overview.service';
import { CreateTaskDocumentLinkDTO, TaskDocumentLinkQueryDTO, TaskOverviewQueryDTO } from './dto';

/** The task overview: every task with its people, project managers, time and document, read in one call. */
@ApiTags('TaskOverview')
@UseGuards(TenantPermissionGuard, PermissionGuard)
@Controller('/task-overview')
export class TaskOverviewController {
	constructor(private readonly taskOverviewService: TaskOverviewService) {}

	@ApiOperation({ summary: "The organization's tasks with assignees, project managers, time and document." })
	@ApiResponse({ status: HttpStatus.OK })
	@Permissions(PermissionsEnum.ALL_ORG_VIEW, PermissionsEnum.ORG_TASK_VIEW)
	@Get('/')
	@UseValidationPipe({ whitelist: true, transform: true })
	async overview(@Query() query: TaskOverviewQueryDTO): Promise<ITaskOverview> {
		return this.taskOverviewService.overview(query);
	}
}

/** Links from tasks to documents: who may read a task reads them, who may edit it adds and removes them. */
@ApiTags('TaskDocumentLink')
@UseGuards(TenantPermissionGuard, PermissionGuard)
@Controller('/task-document-link')
export class TaskDocumentLinkController {
	constructor(private readonly taskOverviewService: TaskOverviewService) {}

	@ApiOperation({ summary: "A task's document links." })
	@Permissions(PermissionsEnum.ALL_ORG_VIEW, PermissionsEnum.ORG_TASK_VIEW)
	@Get('/')
	@UseValidationPipe({ whitelist: true })
	async findByTask(@Query() query: TaskDocumentLinkQueryDTO): Promise<ITaskDocumentLink[]> {
		return this.taskOverviewService.findLinks(query);
	}

	@ApiOperation({ summary: 'Add a document link to a task.' })
	@HttpCode(HttpStatus.CREATED)
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT)
	@Post('/')
	@UseValidationPipe({ whitelist: true })
	async create(@Body() input: CreateTaskDocumentLinkDTO): Promise<ITaskDocumentLink> {
		return this.taskOverviewService.addLink(input);
	}

	@ApiOperation({ summary: 'Remove a document link.' })
	@HttpCode(HttpStatus.NO_CONTENT)
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT)
	@Delete('/:id')
	@UseValidationPipe({ whitelist: true })
	async remove(@Param('id', UUIDValidationPipe) id: ID, @Query() query: TenantOrganizationBaseDTO): Promise<void> {
		await this.taskOverviewService.removeLink(id, query);
	}
}
