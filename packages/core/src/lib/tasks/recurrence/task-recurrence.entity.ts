import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { JoinColumn, RelationId } from 'typeorm';
import { IsDateString, IsEnum, IsInt, IsOptional, IsUUID, Max, Min } from 'class-validator';
import { ID, ITask, ITaskRecurrence, TaskRecurrenceFrequencyEnum } from '@gauzy/contracts';
import { Task, TenantOrganizationBaseEntity } from '../../core/entities/internal';
import { ColumnIndex, MultiORMColumn, MultiORMEntity, MultiORMManyToOne } from '../../core/decorators/entity';
import { MikroOrmTaskRecurrenceRepository } from './repository/mikro-orm-task-recurrence.repository';

/**
 * A recurring task's rule (Hubstaff Tasks' recurring tasks). It sits on the task that is due next; finishing that task
 * creates the next one and moves the rule to it.
 */
@MultiORMEntity('task_recurrence', { mikroOrmRepository: () => MikroOrmTaskRecurrenceRepository })
export class TaskRecurrence extends TenantOrganizationBaseEntity implements ITaskRecurrence {
	@ApiProperty({ enum: TaskRecurrenceFrequencyEnum })
	@IsEnum(TaskRecurrenceFrequencyEnum)
	@MultiORMColumn({ length: 16 })
	frequency: TaskRecurrenceFrequencyEnum;

	@ApiPropertyOptional({ type: () => Number, default: 1 })
	@IsOptional()
	@IsInt()
	@Min(1)
	@Max(365)
	@MultiORMColumn({ type: 'int', default: 1 })
	interval: number;

	@ApiPropertyOptional({ type: () => Number })
	@IsOptional()
	@IsInt()
	@Min(0)
	@Max(6)
	@MultiORMColumn({ type: 'int', nullable: true })
	weekday?: number | null;

	@ApiPropertyOptional({ type: () => Number })
	@IsOptional()
	@IsInt()
	@Min(1)
	@Max(31)
	@MultiORMColumn({ type: 'int', nullable: true })
	monthDay?: number | null;

	@ApiPropertyOptional({ type: () => Date })
	@IsOptional()
	@IsDateString()
	@MultiORMColumn({ nullable: true })
	endsOn?: Date | null;

	@ApiPropertyOptional({ type: () => Number, default: 0 })
	@IsOptional()
	@IsInt()
	@MultiORMColumn({ type: 'int', default: 0 })
	occurrences: number;

	@ApiPropertyOptional({ type: () => String })
	@IsOptional()
	@IsUUID()
	@MultiORMColumn({ nullable: true })
	lastRolledTaskId?: ID | null;

	/** The task due next: deleting it deletes the rule. */
	@MultiORMManyToOne(() => Task, { onDelete: 'CASCADE' })
	@JoinColumn()
	task?: ITask;

	@ApiProperty({ type: () => String })
	@IsUUID()
	@RelationId((it: TaskRecurrence) => it.task)
	@ColumnIndex()
	@MultiORMColumn({ relationId: true })
	taskId: ID;
}
