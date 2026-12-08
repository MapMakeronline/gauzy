import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsUUID } from 'class-validator';
import { ID, ITaskEpicsFindInput } from '@gauzy/contracts';
import { TenantOrganizationBaseDTO } from '../../core/dto';

/** The epics of an organization, optionally of one project. */
export class TaskEpicsQueryDTO extends TenantOrganizationBaseDTO implements ITaskEpicsFindInput {
	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsUUID()
	readonly projectId?: ID;
}
