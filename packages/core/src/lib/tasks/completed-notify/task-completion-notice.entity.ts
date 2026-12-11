import { RelationId, JoinColumn } from 'typeorm';
import { ID, ITask } from '@gauzy/contracts';
import { Task, TenantOrganizationBaseEntity } from '../../core/entities/internal';
import { ColumnIndex, MultiORMColumn, MultiORMEntity, MultiORMManyToOne } from '../../core/decorators/entity';
import { MikroOrmTaskCompletionNoticeRepository } from './repository/mikro-orm-task-completion-notice.repository';

/**
 * That a task's completion was announced: one row per task while it stays finished, so saving a finished task again
 * announces nothing. Reopening the task removes the row, so finishing it again is announced again.
 */
@MultiORMEntity('task_completion_notice', { mikroOrmRepository: () => MikroOrmTaskCompletionNoticeRepository })
export class TaskCompletionNotice extends TenantOrganizationBaseEntity {
	@MultiORMManyToOne(() => Task, { onDelete: 'CASCADE' })
	@JoinColumn()
	task?: ITask;

	@RelationId((it: TaskCompletionNotice) => it.task)
	@ColumnIndex({ unique: true })
	@MultiORMColumn({ relationId: true })
	taskId: ID;
}
