import { RelationId, JoinColumn } from 'typeorm';
import { ID, IEmployee } from '@gauzy/contracts';
import { Employee, TenantOrganizationBaseEntity } from '../core/entities/internal';
import { ColumnIndex, MultiORMColumn, MultiORMEntity, MultiORMManyToOne } from '../core/decorators/entity';
import { MikroOrmStandupUpdateRepository } from './repository/mikro-orm-standup-update.repository';

/**
 * One person's stand-up update for one day: the answers as JSON text (the same on every database), and whether a
 * blocker was reported. One per person and day.
 */
@MultiORMEntity('standup_update', { mikroOrmRepository: () => MikroOrmStandupUpdateRepository })
export class StandupUpdate extends TenantOrganizationBaseEntity {
	/** The day, `YYYY-MM-DD`. */
	@ColumnIndex()
	@MultiORMColumn({ length: 10 })
	date: string;

	/** `IStandupAnswer[]` as JSON. */
	@MultiORMColumn({ type: 'text' })
	answers: string;

	@MultiORMColumn({ default: false })
	hasBlocker: boolean;

	@MultiORMManyToOne(() => Employee, { onDelete: 'CASCADE' })
	@JoinColumn()
	employee?: IEmployee;

	@RelationId((it: StandupUpdate) => it.employee)
	@ColumnIndex()
	@MultiORMColumn({ relationId: true })
	employeeId: ID;
}
