import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskDocumentLink } from '../task-document-link.entity';

@Injectable()
export class TypeOrmTaskDocumentLinkRepository extends Repository<TaskDocumentLink> {
	constructor(@InjectRepository(TaskDocumentLink) readonly repository: Repository<TaskDocumentLink>) {
		super(repository.target, repository.manager, repository.queryRunner);
	}
}
