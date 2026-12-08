import { MikroOrmBaseEntityRepository } from '../../../core/repository/mikro-orm-base-entity.repository';
import { TaskChecklistItem } from '../task-checklist-item.entity';

export class MikroOrmTaskChecklistItemRepository extends MikroOrmBaseEntityRepository<TaskChecklistItem> {}
