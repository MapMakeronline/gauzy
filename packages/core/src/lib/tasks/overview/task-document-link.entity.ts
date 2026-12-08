import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { JoinColumn, RelationId } from 'typeorm';
import { IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { ID, ITask, ITaskDocumentLink } from '@gauzy/contracts';
import { Task, TenantOrganizationBaseEntity } from '../../core/entities/internal';
import { ColumnIndex, MultiORMColumn, MultiORMEntity, MultiORMManyToOne } from '../../core/decorators/entity';
import { MikroOrmTaskDocumentLinkRepository } from './repository/mikro-orm-task-document-link.repository';

/** A link from a task to a document (a file in OpenCloud, a sheet, a PDF). It goes with its task. */
@MultiORMEntity('task_document_link', { mikroOrmRepository: () => MikroOrmTaskDocumentLinkRepository })
export class TaskDocumentLink extends TenantOrganizationBaseEntity implements ITaskDocumentLink {
	@ApiProperty({ type: () => String })
	@IsString()
	@MaxLength(255)
	@MultiORMColumn({ length: 255 })
	name: string;

	@ApiProperty({ type: () => String })
	@IsString()
	@MaxLength(2000)
	@MultiORMColumn({ length: 2000 })
	url: string;

	@ApiPropertyOptional({ type: () => Number, default: 0 })
	@IsOptional()
	@IsInt()
	@Min(0)
	@MultiORMColumn({ type: 'int', default: 0 })
	position: number;

	/** The task: deleting it deletes its links. */
	@MultiORMManyToOne(() => Task, { onDelete: 'CASCADE' })
	@JoinColumn()
	task?: ITask;

	@ApiProperty({ type: () => String })
	@IsUUID()
	@RelationId((it: TaskDocumentLink) => it.task)
	@ColumnIndex()
	@MultiORMColumn({ relationId: true })
	taskId: ID;
}
