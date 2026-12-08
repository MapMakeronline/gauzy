import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsDateString, IsEnum, IsInt, IsOptional, IsUUID, Max, Min, ValidateIf } from 'class-validator';
import {
	ID,
	ITaskRecurrenceFindInput,
	ITaskRecurrenceSaveInput,
	TaskRecurrenceFrequencyEnum
} from '@gauzy/contracts';
import { TenantOrganizationBaseDTO } from '../../../core/dto';

/** A task's recurrence. */
export class TaskRecurrenceQueryDTO extends TenantOrganizationBaseDTO implements ITaskRecurrenceFindInput {
	@ApiProperty({ type: () => String })
	@IsUUID()
	readonly taskId: ID;
}

/** A task's rule: how often it comes back once finished. */
export class SaveTaskRecurrenceDTO extends TenantOrganizationBaseDTO implements ITaskRecurrenceSaveInput {
	@ApiProperty({ type: () => String })
	@IsUUID()
	readonly taskId: ID;

	@ApiProperty({ enum: TaskRecurrenceFrequencyEnum })
	@IsEnum(TaskRecurrenceFrequencyEnum)
	readonly frequency: TaskRecurrenceFrequencyEnum;

	@ApiPropertyOptional({ type: () => Number, default: 1 })
	@IsOptional()
	@IsInt()
	@Min(1)
	@Max(365)
	readonly interval: number = 1;

	@ApiPropertyOptional({ type: () => Number })
	@IsOptional()
	@ValidateIf((_, value) => value !== null)
	@IsInt()
	@Min(0)
	@Max(6)
	readonly weekday?: number | null;

	@ApiPropertyOptional({ type: () => Number })
	@IsOptional()
	@ValidateIf((_, value) => value !== null)
	@IsInt()
	@Min(1)
	@Max(31)
	readonly monthDay?: number | null;

	@ApiPropertyOptional({ type: () => Date })
	@IsOptional()
	@ValidateIf((_, value) => value !== null)
	@IsDateString()
	readonly endsOn?: Date | null;
}
