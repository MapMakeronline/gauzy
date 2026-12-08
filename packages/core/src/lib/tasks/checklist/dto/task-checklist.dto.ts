import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsBoolean, IsDateString, IsInt, IsNotEmpty, IsOptional, IsString, IsUUID, MaxLength, Min, ValidateIf } from 'class-validator';
import {
	ID,
	ITaskChecklistFindInput,
	ITaskChecklistItemCreateInput,
	ITaskChecklistItemUpdateInput
} from '@gauzy/contracts';
import { TenantOrganizationBaseDTO } from '../../../core/dto';

/** A task's checklist. */
export class TaskChecklistQueryDTO extends TenantOrganizationBaseDTO implements ITaskChecklistFindInput {
	@ApiProperty({ type: () => String })
	@IsUUID()
	readonly taskId: ID;
}

/** A new item, added at the end. */
export class CreateTaskChecklistItemDTO extends TenantOrganizationBaseDTO implements ITaskChecklistItemCreateInput {
	@ApiProperty({ type: () => String })
	@IsUUID()
	readonly taskId: ID;

	@ApiProperty({ type: () => String })
	@IsString()
	@IsNotEmpty()
	@MaxLength(500)
	readonly title: string;

	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@ValidateIf((_, value) => value !== null)
	@IsUUID()
	readonly assigneeId?: ID | null;

	@ApiPropertyOptional({ type: () => Date })
	@IsOptional()
	@ValidateIf((_, value) => value !== null)
	@IsDateString()
	readonly dueDate?: Date | null;
}

/** What changes on an item; what is left out stays. */
export class UpdateTaskChecklistItemDTO extends TenantOrganizationBaseDTO implements ITaskChecklistItemUpdateInput {
	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsString()
	@IsNotEmpty()
	@MaxLength(500)
	readonly title?: string;

	@ApiPropertyOptional({ type: () => Boolean })
	@IsOptional()
	@IsBoolean()
	readonly isDone?: boolean;

	@ApiPropertyOptional({ type: () => Number })
	@IsOptional()
	@IsInt()
	@Min(0)
	readonly position?: number;

	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@ValidateIf((_, value) => value !== null)
	@IsUUID()
	readonly assigneeId?: ID | null;

	@ApiPropertyOptional({ type: () => Date })
	@IsOptional()
	@ValidateIf((_, value) => value !== null)
	@IsDateString()
	readonly dueDate?: Date | null;
}
