import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { StandupUpdate } from '../standup-update.entity';

@Injectable()
export class TypeOrmStandupUpdateRepository extends Repository<StandupUpdate> {
	constructor(@InjectRepository(StandupUpdate) readonly repository: Repository<StandupUpdate>) {
		super(repository.target, repository.manager, repository.queryRunner);
	}
}
