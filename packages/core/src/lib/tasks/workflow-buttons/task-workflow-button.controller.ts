import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { ID, ITask, ITaskWorkflowButton, PermissionsEnum } from '@gauzy/contracts';
import { Permissions } from '../../shared/decorators';
import { PermissionGuard, TenantPermissionGuard } from '../../shared/guards';
import { UseValidationPipe, UUIDValidationPipe } from '../../shared/pipes';
import { TenantOrganizationBaseDTO } from '../../core/dto';
import { TaskWorkflowButtonService } from './task-workflow-button.service';
import {
	ApplyTaskWorkflowButtonDTO,
	CreateTaskWorkflowButtonDTO,
	TaskWorkflowButtonsQueryDTO,
	UpdateTaskWorkflowButtonDTO
} from './dto';

/**
 * Workflow buttons: who may read tasks sees them, who may set up the task settings defines them, who may edit tasks
 * clicks them.
 */
@ApiTags('TaskWorkflowButton')
@UseGuards(TenantPermissionGuard, PermissionGuard)
@Controller('/task-workflow-buttons')
export class TaskWorkflowButtonController {
	constructor(private readonly service: TaskWorkflowButtonService) {}

	@ApiOperation({ summary: 'The workflow buttons of an organization, of a project, or of a status.' })
	@Permissions(PermissionsEnum.ALL_ORG_VIEW, PermissionsEnum.ORG_TASK_VIEW)
	@Get('/')
	@UseValidationPipe({ whitelist: true })
	async find(@Query() query: TaskWorkflowButtonsQueryDTO): Promise<ITaskWorkflowButton[]> {
		return this.service.find(query);
	}

	@ApiOperation({ summary: 'Define a workflow button.' })
	@HttpCode(HttpStatus.CREATED)
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_SETTING)
	@Post('/')
	@UseValidationPipe({ whitelist: true })
	async create(@Body() input: CreateTaskWorkflowButtonDTO): Promise<ITaskWorkflowButton> {
		return this.service.create(input);
	}

	@ApiOperation({ summary: 'Change a workflow button.' })
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_SETTING)
	@Put('/:id')
	@UseValidationPipe({ whitelist: true })
	async update(@Param('id', UUIDValidationPipe) id: ID, @Body() input: UpdateTaskWorkflowButtonDTO): Promise<ITaskWorkflowButton> {
		return this.service.update(id, input);
	}

	@ApiOperation({ summary: 'Remove a workflow button.' })
	@HttpCode(HttpStatus.NO_CONTENT)
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_SETTING)
	@Delete('/:id')
	@UseValidationPipe({ whitelist: true })
	async remove(@Param('id', UUIDValidationPipe) id: ID, @Query() query: TenantOrganizationBaseDTO): Promise<void> {
		await this.service.remove(id, query);
	}

	@ApiOperation({ summary: 'Click a workflow button on a task: its status and, when set, its people change.' })
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT)
	@Post('/:id/apply')
	@UseValidationPipe({ whitelist: true })
	async apply(@Param('id', UUIDValidationPipe) id: ID, @Body() input: ApplyTaskWorkflowButtonDTO): Promise<ITask> {
		return this.service.apply(id, input);
	}
}
