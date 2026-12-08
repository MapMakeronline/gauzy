import { MikroOrmBaseEntityRepository } from '../../../core/repository/mikro-orm-base-entity.repository';
import { TaskCompletionNotice } from '../task-completion-notice.entity';

export class MikroOrmTaskCompletionNoticeRepository extends MikroOrmBaseEntityRepository<TaskCompletionNotice> {}
