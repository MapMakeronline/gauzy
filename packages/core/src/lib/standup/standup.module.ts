import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { MikroOrmModule } from '@mikro-orm/nestjs';
import { RolePermissionModule } from '../role-permission/role-permission.module';
import { StandupQuestion } from './standup-question.entity';
import { StandupUpdate } from './standup-update.entity';
import { StandupController } from './standup.controller';
import { StandupService } from './standup.service';
import { TypeOrmStandupQuestionRepository } from './repository/type-orm-standup-question.repository';
import { TypeOrmStandupUpdateRepository } from './repository/type-orm-standup-update.repository';
import { MikroOrmStandupQuestionRepository } from './repository/mikro-orm-standup-question.repository';
import { MikroOrmStandupUpdateRepository } from './repository/mikro-orm-standup-update.repository';

/** Stand-ups, as in Hubstaff Tasks: daily questions and each person's answers. */
@Module({
	imports: [
		TypeOrmModule.forFeature([StandupQuestion, StandupUpdate]),
		MikroOrmModule.forFeature([StandupQuestion, StandupUpdate]),
		RolePermissionModule
	],
	controllers: [StandupController],
	providers: [
		StandupService,
		TypeOrmStandupQuestionRepository,
		TypeOrmStandupUpdateRepository,
		MikroOrmStandupQuestionRepository,
		MikroOrmStandupUpdateRepository
	],
	exports: [StandupService]
})
export class StandupModule {}
