import { ID } from '@gauzy/contracts';
import { TenantOrganizationBaseEntity } from '../../core/entities/internal';
import { ColumnIndex, MultiORMColumn, MultiORMEntity } from '../../core/decorators/entity';
import { MikroOrmTaskWorkflowButtonRepository } from './repository/mikro-orm-task-workflow-button.repository';

/**
 * A workflow button: on a task in `fromStatusId`, one click moves it to `toStatusId` and, optionally, hands it to
 * given people. The people are kept as JSON text (the same on every database).
 */
@MultiORMEntity('task_workflow_button', { mikroOrmRepository: () => MikroOrmTaskWorkflowButtonRepository })
export class TaskWorkflowButton extends TenantOrganizationBaseEntity {
	@ColumnIndex()
	@MultiORMColumn({ type: 'uuid', nullable: true })
	projectId?: ID | null;

	@ColumnIndex()
	@MultiORMColumn({ type: 'uuid' })
	fromStatusId: ID;

	@MultiORMColumn({ length: 60 })
	label: string;

	@MultiORMColumn({ type: 'uuid' })
	toStatusId: ID;

	/** `ID[]` as JSON. */
	@MultiORMColumn({ type: 'text', nullable: true })
	assigneeIds?: string | null;

	@MultiORMColumn({ default: false })
	replaceAssignees: boolean;

	@MultiORMColumn({ type: 'int', default: 0 })
	position: number;
}
