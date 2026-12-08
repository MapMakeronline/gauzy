import { BadRequestException, Controller, Post, Body, Get, Param, UseGuards, Query } from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
import {
	IIntegrationTenant,
	IHubstaffOrganization,
	IHubstaffProject,
	IIntegrationMap,
	IIntegrationSetting,
	PermissionsEnum,
	ICreateHubstaffIntegrationInput,
	ID
} from '@gauzy/contracts';
import { PermissionGuard, Permissions, TenantPermissionGuard, UUIDValidationPipe } from '@gauzy/core';
import { HubstaffService, IHubstaffAccessTokenResponse } from './hubstaff.service';

@ApiTags('Hubstaff Integrations')
@UseGuards(TenantPermissionGuard, PermissionGuard)
@Permissions(PermissionsEnum.INTEGRATION_ADD, PermissionsEnum.INTEGRATION_EDIT)
@Controller('/integration/hubstaff')
export class HubstaffController {
	constructor(private readonly _hubstaffService: HubstaffService) {}

	/**
	 * [GARD] The API masks integration secrets in its answers, so the webapp only ever holds a masked token
	 * (`****abcd`). The real access token is read by the integration's id; a token from the client is used only when
	 * it is not masked.
	 */
	private async resolveToken(integrationId: ID | undefined, token: string | undefined): Promise<string> {
		if (integrationId) {
			const setting = await this._hubstaffService.getHubstaffToken(integrationId);
			if (setting?.settingsValue) return setting.settingsValue;
		}
		if (token && !String(token).includes('*')) return token;
		throw new BadRequestException('Hubstaff integrationId is required to resolve the access token');
	}

	/**
	 * Get Hubstaff token by integration ID
	 *
	 * @param integrationId The ID of the integration
	 * @returns Integration setting containing the Hubstaff token
	 */
	@Get('/token/:integrationId')
	async getHubstaffTokenByIntegration(
		@Param('integrationId', UUIDValidationPipe) integrationId: ID
	): Promise<IIntegrationSetting> {
		return await this._hubstaffService.getHubstaffToken(integrationId);
	}

	/**
	 * Refresh Hubstaff token by integration ID
	 *
	 * @param integrationId The ID of the integration
	 * @returns An object carrying the refreshed `access_token` and its optional metadata
	 * (`token_type`, `expires_in`, `scope`). The refresh token itself is rotated server-side and is
	 * deliberately NOT part of the response.
	 */
	@Get('/refresh-token/:integrationId')
	async refreshHubstaffTokenByIntegration(
		@Param('integrationId', UUIDValidationPipe) integrationId: ID
	): Promise<IHubstaffAccessTokenResponse> {
		return await this._hubstaffService.refreshToken(integrationId);
	}

	/**
	 * Create a new Hubstaff integration
	 *
	 * @param body The input data for creating the integration
	 * @returns The created integration tenant
	 */
	@Post('/integration')
	async create(@Body() body: ICreateHubstaffIntegrationInput): Promise<IIntegrationTenant> {
		return await this._hubstaffService.addIntegration(body);
	}

	/**
	 * Get organizations from Hubstaff
	 *
	 * @param token The authentication token
	 * @returns List of Hubstaff organizations
	 */
	@Get('/organizations')
	async getOrganizations(
		@Query('token') token: string,
		@Query('integrationId') integrationId?: ID
	): Promise<IHubstaffOrganization[]> {
		return await this._hubstaffService.fetchOrganizations(await this.resolveToken(integrationId, token));
	}

	/**
	 * Get projects for a specific organization from Hubstaff
	 *
	 * @param organizationId The ID of the organization
	 * @param token The authentication token
	 * @returns List of projects for the organization
	 */
	@Get('/projects/:organizationId')
	async getProjects(
		@Param('organizationId') organizationId: ID,
		@Query('token') token: string,
		@Query('integrationId') integrationId?: ID
	): Promise<IHubstaffProject[]> {
		return await this._hubstaffService.fetchOrganizationProjects({
			token: await this.resolveToken(integrationId, token),
			organizationId
		});
	}

	/**
	 * Sync projects data with Hubstaff
	 *
	 * @param input The input data for syncing projects
	 * @returns List of integration maps after syncing
	 */
	@Post('/sync-projects')
	async syncProjects(@Body() input: any): Promise<IIntegrationMap[]> {
		return await this._hubstaffService.syncProjects({
			...input,
			// A project's data is read from Hubstaff: what a client sends as the whole project is not taken.
			projects: (Array.isArray(input?.projects) ? input.projects : []).map(({ full, ...project }) => project),
			token: await this.resolveToken(input?.integrationId, input?.token)
		});
	}

	/**
	 * Sync organizations data with Hubstaff
	 *
	 * @param input The input data for syncing organizations
	 * @returns List of integration maps after syncing
	 */
	@Post('/sync-organizations')
	async syncOrganizations(@Body() input: any): Promise<IIntegrationMap[]> {
		return await this._hubstaffService.syncOrganizations({
			...input,
			token: await this.resolveToken(input?.integrationId, input?.token)
		});
	}

	/**
	 * Automatically sync data for an integration with Hubstaff
	 *
	 * @param integrationId The ID of the integration
	 * @param body The input data for auto-sync
	 * @returns Result of the auto-sync operation
	 */
	@Post('/auto-sync/:integrationId')
	async autoSync(
		@Param('integrationId', UUIDValidationPipe) integrationId: ID,
		@Body() body
	): Promise<Object[]> {
		return await this._hubstaffService.autoSync({
			...body,
			token: await this.resolveToken(integrationId, body?.token),
			integrationId
		});
	}
}
