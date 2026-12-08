import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskChecklistItem } from '../task-checklist-item.entity';

@Injectable()
export class TypeOrmTaskChecklistItemRepository extends Repository<TaskChecklistItem> {
	constructor(@InjectRepository(TaskChecklistItem) readonly repository: Repository<TaskChecklistItem>) {
		super(repository.target, repository.manager, repository.queryRunner);
	}
}
