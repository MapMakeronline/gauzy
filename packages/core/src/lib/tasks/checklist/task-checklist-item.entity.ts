import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { JoinColumn, RelationId } from 'typeorm';
import { IsBoolean, IsDateString, IsInt, IsOptional, IsString, IsUUID, MaxLength, Min } from 'class-validator';
import { ID, IEmployee, ITask, ITaskChecklistItem } from '@gauzy/contracts';
import { Employee, Task, TenantOrganizationBaseEntity } from '../../core/entities/internal';
import { ColumnIndex, MultiORMColumn, MultiORMEntity, MultiORMManyToOne } from '../../core/decorators/entity';
import { MikroOrmTaskChecklistItemRepository } from './repository/mikro-orm-task-checklist-item.repository';

/**
 * One item of a task's checklist (Hubstaff Tasks' checklists): a line ticked off, optionally for one person by a
 * date. It goes with its task.
 */
@MultiORMEntity('task_checklist_item', { mikroOrmRepository: () => MikroOrmTaskChecklistItemRepository })
export class TaskChecklistItem extends TenantOrganizationBaseEntity implements ITaskChecklistItem {
	@ApiProperty({ type: () => String })
	@IsString()
	@MaxLength(500)
	@MultiORMColumn({ length: 500 })
	title: string;

	@ApiPropertyOptional({ type: () => Boolean, default: false })
	@IsOptional()
	@IsBoolean()
	@MultiORMColumn({ default: false })
	isDone: boolean;

	@ApiPropertyOptional({ type: () => Number, default: 0 })
	@IsOptional()
	@IsInt()
	@Min(0)
	@MultiORMColumn({ type: 'int', default: 0 })
	position: number;

	@ApiPropertyOptional({ type: () => Date })
	@IsOptional()
	@IsDateString()
	@MultiORMColumn({ nullable: true })
	doneAt?: Date | null;

	@ApiPropertyOptional({ type: () => Date })
	@IsOptional()
	@IsDateString()
	@MultiORMColumn({ nullable: true })
	dueDate?: Date | null;

	/*
	|--------------------------------------------------------------------------
	| @ManyToOne
	|--------------------------------------------------------------------------
	*/

	/** The task the item belongs to: deleting the task deletes its checklist. */
	@MultiORMManyToOne(() => Task, { onDelete: 'CASCADE' })
	@JoinColumn()
	task?: ITask;

	@ApiProperty({ type: () => String })
	@IsUUID()
	@RelationId((it: TaskChecklistItem) => it.task)
	@ColumnIndex()
	@MultiORMColumn({ relationId: true })
	taskId: ID;

	/** Who the item is for, if anyone: removing the employee leaves the item for no one. */
	@MultiORMManyToOne(() => Employee, { nullable: true, onDelete: 'SET NULL' })
	@JoinColumn()
	assignee?: IEmployee | null;

	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsUUID()
	@RelationId((it: TaskChecklistItem) => it.assignee)
	@ColumnIndex()
	@MultiORMColumn({ nullable: true, relationId: true })
	assigneeId?: ID | null;
}
