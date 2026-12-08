import { Body, Controller, Delete, Get, HttpCode, HttpStatus, Put, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiResponse, ApiTags } from '@nestjs/swagger';
import { ITaskRecurrence, PermissionsEnum } from '@gauzy/contracts';
import { Permissions } from '../../shared/decorators';
import { PermissionGuard, TenantPermissionGuard } from '../../shared/guards';
import { UseValidationPipe } from '../../shared/pipes';
import { TaskRecurrenceService } from './task-recurrence.service';
import { SaveTaskRecurrenceDTO, TaskRecurrenceQueryDTO } from './dto';

/**
 * Recurring tasks (Hubstaff Tasks' recurring tasks): who may read a task reads its rule, who may edit it sets or
 * stops it.
 */
@ApiTags('TaskRecurrence')
@UseGuards(TenantPermissionGuard, PermissionGuard)
@Controller('/task-recurrence')
export class TaskRecurrenceController {
	constructor(private readonly taskRecurrenceService: TaskRecurrenceService) {}

	@ApiOperation({ summary: "A task's recurrence rule, or nothing when it does not recur." })
	@ApiResponse({ status: HttpStatus.OK })
	@Permissions(PermissionsEnum.ALL_ORG_VIEW, PermissionsEnum.ORG_TASK_VIEW)
	@Get('/')
	@UseValidationPipe({ whitelist: true })
	async findByTask(@Query() query: TaskRecurrenceQueryDTO): Promise<ITaskRecurrence | null> {
		return this.taskRecurrenceService.findByTask(query);
	}

	@ApiOperation({ summary: "Set a task's recurrence rule." })
	@ApiResponse({ status: HttpStatus.OK })
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT)
	@Put('/')
	@UseValidationPipe({ whitelist: true, transform: true })
	async save(@Body() input: SaveTaskRecurrenceDTO): Promise<ITaskRecurrence> {
		return this.taskRecurrenceService.save(input);
	}

	@ApiOperation({ summary: 'Stop a task recurring.' })
	@ApiResponse({ status: HttpStatus.NO_CONTENT })
	@HttpCode(HttpStatus.NO_CONTENT)
	@Permissions(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT)
	@Delete('/')
	@UseValidationPipe({ whitelist: true })
	async remove(@Query() query: TaskRecurrenceQueryDTO): Promise<void> {
		await this.taskRecurrenceService.remove(query);
	}
}
