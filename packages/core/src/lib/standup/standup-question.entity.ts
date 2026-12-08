import { IStandupQuestion } from '@gauzy/contracts';
import { TenantOrganizationBaseEntity } from '../core/entities/internal';
import { MultiORMColumn, MultiORMEntity } from '../core/decorators/entity';
import { MikroOrmStandupQuestionRepository } from './repository/mikro-orm-standup-question.repository';

/** One question of the organization's stand-up. */
@MultiORMEntity('standup_question', { mikroOrmRepository: () => MikroOrmStandupQuestionRepository })
export class StandupQuestion extends TenantOrganizationBaseEntity implements IStandupQuestion {
	@MultiORMColumn({ length: 500 })
	text: string;

	@MultiORMColumn({ default: false })
	isRequired: boolean;

	@MultiORMColumn({ default: false })
	flagsBlocker: boolean;

	@MultiORMColumn({ type: 'int', default: 0 })
	position: number;
}
