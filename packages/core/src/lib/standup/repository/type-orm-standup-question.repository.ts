import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StandupQuestion } from '../standup-question.entity';

@Injectable()
export class TypeOrmStandupQuestionRepository extends Repository<StandupQuestion> {
	constructor(@InjectRepository(StandupQuestion) readonly repository: Repository<StandupQuestion>) {
		super(repository.target, repository.manager, repository.queryRunner);
	}
}
