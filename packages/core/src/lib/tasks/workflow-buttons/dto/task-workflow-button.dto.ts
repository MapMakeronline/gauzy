import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { ArrayMaxSize, IsArray, IsBoolean, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateIf } from 'class-validator';
import { ID, ITaskWorkflowButtonApplyInput, ITaskWorkflowButtonInput, ITaskWorkflowButtonsQuery } from '@gauzy/contracts';
import { TenantOrganizationBaseDTO } from '../../../core/dto';

export class TaskWorkflowButtonsQueryDTO extends TenantOrganizationBaseDTO implements ITaskWorkflowButtonsQuery {
	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsUUID()
	readonly projectId?: ID;

	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsUUID()
	readonly fromStatusId?: ID;
}

export class CreateTaskWorkflowButtonDTO extends TenantOrganizationBaseDTO implements ITaskWorkflowButtonInput {
	@ApiPropertyOptional({ type: () => String, nullable: true })
	@IsOptional()
	@ValidateIf((_, v) => v !== null)
	@IsUUID()
	readonly projectId?: ID | null;

	@ApiProperty({ type: () => String })
	@IsUUID()
	readonly fromStatusId: ID;

	@ApiProperty({ type: () => String })
	@IsString()
	@MaxLength(60)
	readonly label: string;

	@ApiProperty({ type: () => String })
	@IsUUID()
	readonly toStatusId: ID;

	@ApiPropertyOptional({ type: () => [String] })
	@IsOptional()
	@IsArray()
	@ArrayMaxSize(20)
	@IsUUID('all', { each: true })
	readonly assigneeIds?: ID[];

	@ApiPropertyOptional({ type: () => Boolean })
	@IsOptional()
	@IsBoolean()
	readonly replaceAssignees?: boolean;

	@ApiPropertyOptional({ type: () => Number })
	@IsOptional()
	@IsInt()
	@Min(0)
	readonly position?: number;
}

export class UpdateTaskWorkflowButtonDTO extends TenantOrganizationBaseDTO implements Partial<ITaskWorkflowButtonInput> {
	@ApiPropertyOptional({ type: () => String, nullable: true })
	@IsOptional()
	@ValidateIf((_, v) => v !== null)
	@IsUUID()
	readonly projectId?: ID | null;

	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsUUID()
	readonly fromStatusId?: ID;

	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsString()
	@MaxLength(60)
	readonly label?: string;

	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsUUID()
	readonly toStatusId?: ID;

	@ApiPropertyOptional({ type: () => [String] })
	@IsOptional()
	@IsArray()
	@ArrayMaxSize(20)
	@IsUUID('all', { each: true })
	readonly assigneeIds?: ID[];

	@ApiPropertyOptional({ type: () => Boolean })
	@IsOptional()
	@IsBoolean()
	readonly replaceAssignees?: boolean;

	@ApiPropertyOptional({ type: () => Number })
	@IsOptional()
	@IsInt()
	@Min(0)
	readonly position?: number;
}

export class ApplyTaskWorkflowButtonDTO extends TenantOrganizationBaseDTO implements ITaskWorkflowButtonApplyInput {
	@ApiProperty({ type: () => String })
	@IsUUID()
	readonly taskId: ID;
}
