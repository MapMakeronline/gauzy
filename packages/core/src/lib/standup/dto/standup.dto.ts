import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
	ArrayMaxSize,
	IsArray,
	IsBoolean,
	IsOptional,
	IsString,
	IsUUID,
	Matches,
	MaxLength,
	ValidateNested
} from 'class-validator';
import { ID, IStandupQuestionsSaveInput, IStandupUpdateSaveInput, IStandupUpdatesQuery } from '@gauzy/contracts';
import { TenantOrganizationBaseDTO } from '../../core/dto';

const DAY = /^\d{4}-\d{2}-\d{2}$/;

export class StandupQuestionInputDTO {
	@ApiProperty({ type: () => String })
	@IsString()
	@MaxLength(500)
	readonly text: string;

	@ApiPropertyOptional({ type: () => Boolean })
	@IsOptional()
	@IsBoolean()
	readonly isRequired?: boolean;

	@ApiPropertyOptional({ type: () => Boolean })
	@IsOptional()
	@IsBoolean()
	readonly flagsBlocker?: boolean;
}

export class SaveStandupQuestionsDTO extends TenantOrganizationBaseDTO implements IStandupQuestionsSaveInput {
	@ApiProperty({ type: () => [StandupQuestionInputDTO] })
	@IsArray()
	@ArrayMaxSize(10)
	@ValidateNested({ each: true })
	@Type(() => StandupQuestionInputDTO)
	readonly questions: StandupQuestionInputDTO[];
}

export class StandupAnswerInputDTO {
	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsUUID()
	readonly questionId?: ID | null;

	@ApiProperty({ type: () => String })
	@IsString()
	@MaxLength(5000)
	readonly answer: string;
}

export class SaveStandupUpdateDTO extends TenantOrganizationBaseDTO implements IStandupUpdateSaveInput {
	@ApiProperty({ type: () => String, example: '2026-12-08' })
	@Matches(DAY)
	readonly date: string;

	@ApiProperty({ type: () => [StandupAnswerInputDTO] })
	@IsArray()
	@ArrayMaxSize(10)
	@ValidateNested({ each: true })
	@Type(() => StandupAnswerInputDTO)
	readonly answers: StandupAnswerInputDTO[];
}

export class StandupUpdatesQueryDTO extends TenantOrganizationBaseDTO implements IStandupUpdatesQuery {
	@ApiProperty({ type: () => String, example: '2026-12-08' })
	@Matches(DAY)
	readonly date: string;
}
