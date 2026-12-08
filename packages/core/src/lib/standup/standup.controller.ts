import { Body, Controller, Get, Put, Query, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IStandupQuestion, IStandupUpdate, PermissionsEnum } from '@gauzy/contracts';
import { Permissions } from '../shared/decorators';
import { PermissionGuard, TenantPermissionGuard } from '../shared/guards';
import { UseValidationPipe } from '../shared/pipes';
import { TenantOrganizationBaseDTO } from '../core/dto';
import { StandupService } from './standup.service';
import { SaveStandupQuestionsDTO, SaveStandupUpdateDTO, StandupUpdatesQueryDTO } from './dto';

/**
 * Stand-ups: who may read tasks reads the questions and everyone's updates and sends their own; who may edit the
 * organization sets the questions.
 */
@ApiTags('Standup')
@UseGuards(TenantPermissionGuard, PermissionGuard)
@Controller('/standup')
export class StandupController {
	constructor(private readonly standupService: StandupService) {}

	@ApiOperation({ summary: "The organization's stand-up questions." })
	@Permissions(PermissionsEnum.ALL_ORG_VIEW, PermissionsEnum.ORG_TASK_VIEW)
	@Get('/questions')
	@UseValidationPipe({ whitelist: true })
	async questions(@Query() query: TenantOrganizationBaseDTO): Promise<IStandupQuestion[]> {
		return this.standupService.findQuestions(query);
	}

	@ApiOperation({ summary: "Replace the organization's stand-up questions." })
	@Permissions(PermissionsEnum.ALL_ORG_EDIT)
	@Put('/questions')
	@UseValidationPipe({ whitelist: true, transform: true })
	async saveQuestions(@Body() input: SaveStandupQuestionsDTO): Promise<IStandupQuestion[]> {
		return this.standupService.saveQuestions(input);
	}

	@ApiOperation({ summary: "Everyone's stand-up updates for a day, blocked ones first." })
	@Permissions(PermissionsEnum.ALL_ORG_VIEW, PermissionsEnum.ORG_TASK_VIEW)
	@Get('/updates')
	@UseValidationPipe({ whitelist: true })
	async updates(@Query() query: StandupUpdatesQueryDTO): Promise<IStandupUpdate[]> {
		return this.standupService.findForDay(query);
	}

	@ApiOperation({ summary: "Save the signed-in person's stand-up update for a day." })
	@Permissions(PermissionsEnum.ALL_ORG_VIEW, PermissionsEnum.ORG_TASK_VIEW)
	@Put('/updates/me')
	@UseValidationPipe({ whitelist: true, transform: true })
	async saveMine(@Body() input: SaveStandupUpdateDTO): Promise<IStandupUpdate> {
		return this.standupService.saveMine(input);
	}
}
