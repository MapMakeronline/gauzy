import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Transform } from 'class-transformer';
import { IsBoolean, IsDateString, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength } from 'class-validator';
import { ID, ITaskDocumentLinkCreateInput, ITaskOverviewQuery } from '@gauzy/contracts';
import { TenantOrganizationBaseDTO } from '../../../core/dto';

/** The task overview of an organization, optionally of one project. */
export class TaskOverviewQueryDTO extends TenantOrganizationBaseDTO implements ITaskOverviewQuery {
	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsUUID()
	readonly projectId?: ID;

	@ApiPropertyOptional({ type: () => String, description: 'The start of this week in the reader zone (ISO).' })
	@IsOptional()
	@IsDateString()
	readonly weekStart?: string;

	@ApiPropertyOptional({ type: () => Boolean })
	@IsOptional()
	@Transform(({ value }) => value === true || value === 'true')
	@IsBoolean()
	readonly includeDone?: boolean;
}

/** A task's document links. */
export class TaskDocumentLinkQueryDTO extends TenantOrganizationBaseDTO {
	@ApiProperty({ type: () => String })
	@IsUUID()
	readonly taskId: ID;
}

/** A new document link on a task. */
export class CreateTaskDocumentLinkDTO extends TenantOrganizationBaseDTO implements ITaskDocumentLinkCreateInput {
	@ApiProperty({ type: () => String })
	@IsUUID()
	readonly taskId: ID;

	@ApiProperty({ type: () => String })
	@IsString()
	@IsNotEmpty()
	@MaxLength(2000)
	readonly url: string;

	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsString()
	@MaxLength(255)
	readonly name?: string;
}
