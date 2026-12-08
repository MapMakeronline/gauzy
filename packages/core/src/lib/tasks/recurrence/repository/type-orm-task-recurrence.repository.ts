import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskRecurrence } from '../task-recurrence.entity';

@Injectable()
export class TypeOrmTaskRecurrenceRepository extends Repository<TaskRecurrence> {
	constructor(@InjectRepository(TaskRecurrence) readonly repository: Repository<TaskRecurrence>) {
		super(repository.target, repository.manager, repository.queryRunner);
	}
}
