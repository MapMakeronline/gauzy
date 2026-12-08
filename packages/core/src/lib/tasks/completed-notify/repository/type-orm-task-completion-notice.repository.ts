import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskCompletionNotice } from '../task-completion-notice.entity';

@Injectable()
export class TypeOrmTaskCompletionNoticeRepository extends Repository<TaskCompletionNotice> {
	constructor(@InjectRepository(TaskCompletionNotice) readonly repository: Repository<TaskCompletionNotice>) {
		super(repository.target, repository.manager, repository.queryRunner);
	}
}
