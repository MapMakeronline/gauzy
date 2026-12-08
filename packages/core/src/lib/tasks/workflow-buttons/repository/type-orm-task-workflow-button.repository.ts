import { Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { TaskWorkflowButton } from '../task-workflow-button.entity';

@Injectable()
export class TypeOrmTaskWorkflowButtonRepository extends Repository<TaskWorkflowButton> {
	constructor(@InjectRepository(TaskWorkflowButton) readonly repository: Repository<TaskWorkflowButton>) {
		super(repository.target, repository.manager, repository.queryRunner);
	}
}
