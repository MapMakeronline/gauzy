import { MikroOrmBaseEntityRepository } from '../../../core/repository/mikro-orm-base-entity.repository';
import { TaskRecurrence } from '../task-recurrence.entity';

export class MikroOrmTaskRecurrenceRepository extends MikroOrmBaseEntityRepository<TaskRecurrence> {}
