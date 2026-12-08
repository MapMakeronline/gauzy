import { MikroOrmBaseEntityRepository } from '../../core/repository/mikro-orm-base-entity.repository';
import { StandupQuestion } from '../standup-question.entity';

export class MikroOrmStandupQuestionRepository extends MikroOrmBaseEntityRepository<StandupQuestion> {}
