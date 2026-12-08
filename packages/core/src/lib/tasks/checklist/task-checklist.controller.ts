import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Param, Post, Put, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ID, ITaskChecklistItem, PermissionsEnum } from '@gauzy/contracts';
import { Permissions } from '../../shared/decorators';
import { PermissionGuard, TenantPermissionGuard } from '../../shared/guards';
import { UseValidationPipe, UUIDValidationPipe } from '../../shared/pipes';
import { TenantOrganizationBaseDTO } from '../../core/dto';
import { TaskChecklistService } from './task-checklist.service';
import { CreateTaskChecklistItemDTO, TaskChecklistQueryDTO, UpdateTaskChecklistItemDTO } from './dto';

/**
 * Task checklists (Hubstaff Tasks' checklists): who may read a task reads its checklist, who may edit a task
 * changes it.
 */
@ApiTags('TaskChecklist')
@UseGuards(TenantPermissionGuard, PermissionGuard)
@Controller('/task-checklist')
export class TaskChecklistController {
	constructor(private readonly taskChecklistService: TaskChecklistService) {}

	@ApiOperation({ summary: "A task's checklist, in its order." })
	@ApiResponse({ status: HttpStatus.OK })
	@Permissions(PermissionsEnum.ALL_ORG_VIEW, PermissionsEnum.ORG_TASK_VIEW)
	@Get('/')
	@UseValidationPipe({ whitelist: true })
	async findByTask(@Query() query: TaskChecklistQueryDTO): Promise<ITaskChecklistItem[]> {
		return this.taskChecklistService.findByTask(query);
	}

	@ApiOperation({ summary: "Add an item at the end of a task's checklist." })
	@ApiResponse({ status: HttpStatus.CREATED })
	@HttpCode(HttpStatus.CREATED)
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT)
	@Post('/')
	@UseValidationPipe({ whitelist: true })
	async create(@Body() input: CreateTaskChecklistItemDTO): Promise<ITaskChecklistItem> {
		return this.taskChecklistService.create(input);
	}

	@ApiOperation({ summary: 'Change a checklist item: tick it off, rename, reorder, assign or date it.' })
	@ApiResponse({ status: HttpStatus.OK })
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT)
	@Put('/:id')
	@UseValidationPipe({ whitelist: true })
	async update(
		@Param('id', UUIDValidationPipe) id: ID,
		@Body() input: UpdateTaskChecklistItemDTO
	): Promise<ITaskChecklistItem> {
		return this.taskChecklistService.update(id, input);
	}

	@ApiOperation({ summary: 'Remove a checklist item.' })
	@ApiResponse({ status: HttpStatus.NO_CONTENT })
	@HttpCode(HttpStatus.NO_CONTENT)
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT)
	@Delete('/:id')
	@UseValidationPipe({ whitelist: true })
	async delete(@Param('id', UUIDValidationPipe) id: ID, @Query() query: TenantOrganizationBaseDTO): Promise<void> {
		await this.taskChecklistService.delete(id, query);
	}
}
