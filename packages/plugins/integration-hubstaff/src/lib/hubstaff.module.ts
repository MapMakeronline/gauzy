import { HttpModule } from '@nestjs/axios';
import { Module } from '@nestjs/common';
import { CqrsModule } from '@nestjs/cqrs';
import { ConfigModule } from '@gauzy/config';
import {
	IntegrationEntitySettingModule,
	IntegrationEntitySettingTiedModule,
	IntegrationMapModule,
	IntegrationModule,
	IntegrationSettingModule,
	IntegrationTenantModule,
	OrganizationContactModule,
	OrganizationModule,
	OrganizationProjectModule,
	RoleModule,
	RolePermissionModule,
	ScreenshotModule,
	TimeLogModule,
	UserModule
} from '@gauzy/core';
import { HUBSTAFF_API_URL } from './hubstaff.config';
import { HubstaffService } from './hubstaff.service';
import { HubstaffController } from './hubstaff.controller';
import { HubstaffAuthorizationController } from './hubstaff-authorization.controller';

@Module({
	imports: [
		HttpModule.register({ baseURL: HUBSTAFF_API_URL }),
		CqrsModule,
		ConfigModule,
		IntegrationEntitySettingModule,
		IntegrationEntitySettingTiedModule,
		IntegrationMapModule,
		IntegrationModule,
		IntegrationSettingModule,
		IntegrationTenantModule,
		// [GARD] A Hubstaff client is matched to the organization's contact of the same name.
		OrganizationContactModule,
		OrganizationModule,
		OrganizationProjectModule,
		RoleModule,
		RolePermissionModule,
		ScreenshotModule,
		// [GARD] An imported session that grows extends its time log instead of adding a second one.
		TimeLogModule,
		UserModule
	],
	controllers: [HubstaffAuthorizationController, HubstaffController],
	providers: [HubstaffService]
})
export class HubstaffModule {}
