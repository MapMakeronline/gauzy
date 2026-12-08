import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, Validate, ValidatorConstraint, ValidatorConstraintInterface } from 'class-validator';
import { isUUID } from 'class-validator';
import { IOrganizationSprintCompleteInput, OrganizationSprintRollOverTarget } from '@gauzy/contracts';
import { TenantOrganizationBaseDTO } from '../../core/dto';

/** `next`, `backlog` or a sprint id. */
@ValidatorConstraint({ name: 'rollOverTarget', async: false })
class RollOverTargetConstraint implements ValidatorConstraintInterface {
	validate(value: unknown): boolean {
		return value === 'next' || value === 'backlog' || (typeof value === 'string' && isUUID(value));
	}

	defaultMessage(): string {
		return 'moveTo must be "next", "backlog" or a sprint id';
	}
}

/**
 * Completing a sprint: where its unfinished tasks go.
 */
export class CompleteOrganizationSprintDTO extends TenantOrganizationBaseDTO implements IOrganizationSprintCompleteInput {
	@ApiPropertyOptional({
		type: () => String,
		description: '"next" (default): the next sprint, created when there is none; "backlog"; or a sprint id'
	})
	@IsOptional()
	@IsString()
	@Validate(RollOverTargetConstraint)
	readonly moveTo?: OrganizationSprintRollOverTarget;
}
