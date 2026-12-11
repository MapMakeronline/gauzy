import {
	Injectable,
	BadRequestException,
	HttpException,
	HttpStatus,
	Logger,
	NotFoundException,
	Optional
} from '@nestjs/common';
import { HttpService } from '@nestjs/axios';
import { CommandBus } from '@nestjs/cqrs';
import { AxiosError, AxiosResponse } from 'axios';
import { DeepPartial } from 'typeorm';
import { catchError, firstValueFrom, lastValueFrom, map, switchMap } from 'rxjs';
import * as moment from 'moment';
import { environment as env } from '@gauzy/config';
import { isEmpty, isNotEmpty, isObject } from '@gauzy/utils';
import {
	IIntegrationTenant,
	IntegrationEnum,
	IntegrationEntity,
	IIntegrationMap,
	IIntegrationSetting,
	RolesEnum,
	TimeLogType,
	ContactType,
	CurrenciesEnum,
	ProjectBillingEnum,
	TimeLogSourceEnum,
	IIntegrationEntitySetting,
	IDateRangeActivityFilter,
	ComponentLayoutStyleEnum,
	ActivityType,
	IDateRange,
	OrganizationProjectBudgetTypeEnum,
	OrganizationContactBudgetTypeEnum,
	IActivity,
	ID,
	ICreateHubstaffIntegrationInput,
	IHubstaffOrganizationsResponse,
	IHubstaffOrganization,
	IHubstaffProject,
	IHubstaffProjectsResponse,
	IHubstaffProjectResponse,
	IHubstaffTimeSlotActivity,
	IHubstaffLogFromTimeSlots
} from '@gauzy/contracts';
import {
	EmployeeCreateCommand,
	EmployeeGetCommand,
	IntegrationMapService,
	IntegrationMapSyncActivityCommand,
	IntegrationMapSyncEntityCommand,
	IntegrationMapSyncOrganizationCommand,
	IntegrationMapSyncProjectCommand,
	IntegrationMapSyncScreenshotCommand,
	IntegrationMapSyncTaskCommand,
	IntegrationMapSyncTimeLogCommand,
	IntegrationService,
	IntegrationMapSyncTimeSlotCommand,
	IntegrationSettingService,
	UserService,
	RoleService,
	OrganizationService,
	IntegrationTenantService,
	IntegrationTenantSyncService,
	IntegrationTenantUpdateOrCreateCommand,
	OrganizationContactCreateCommand,
	RequestContext,
	TimeLogService,
	OrganizationContactService,
	DEFAULT_ENTITY_SETTINGS,
	PROJECT_TIED_ENTITIES,
	mergeOverlappingDateRanges
} from '@gauzy/core';
import { HUBSTAFF_AUTHORIZATION_URL } from './hubstaff.config';

/**
 * The names a Hubstaff run's result members are counted under in the `integration_tenant.synced` fact.
 */
const HUBSTAFF_SYNC_COUNTED: Readonly<Record<string, string>> = {
	projectsMap: 'project',
	tasks: 'task',
	activities: 'activity',
	screenshots: 'screenshot',
	clients: 'client'
};

/**
 * How many records of each kind one automatic run handled, read off what `autoSync` answers.
 *
 * Each entity setting answers an object of arrays — the projects, tasks, time logs, screenshots or clients it
 * synchronised, some of them nested per project — so each member is counted flat, and only counts leave the run.
 *
 * @param results What the run's entity settings answered.
 * @returns The counts, keyed by entity.
 */
export function hubstaffSyncCounts(results: ReadonlyArray<Record<string, unknown> | undefined>): Record<string, number> {
	const counts: Record<string, number> = {};

	for (const result of results ?? []) {
		for (const [member, entity] of Object.entries(HUBSTAFF_SYNC_COUNTED)) {
			const value = result?.[member];

			if (Array.isArray(value)) {
				counts[entity] = (counts[entity] ?? 0) + value.flat(Infinity).filter((item) => item !== undefined && item !== null).length;
			}
		}
	}

	return counts;
}

/**
 * What the refresh endpoint returns to the client: the short-lived access token only. The refresh
 * token is a long-lived credential and never leaves the server (GHSA-3rqg-gpm9-gx84 class).
 */
export interface IHubstaffAccessTokenResponse {
	access_token: string;
	token_type?: string;
	expires_in?: number;
	scope?: string;
}

/**
 * [GARD] The error a failed Hubstaff read answers the webapp with. An expired or revoked token (Hubstaff's 401) stays a
 * 401: the webapp refreshes the token on a 401 of /integration/hubstaff/ (HubstaffTokenInterceptor) and asks again.
 * It used to become a plain Error (a 500), so the token was never refreshed once it had expired.
 */
export function hubstaffFailure(error: unknown, message: string): Error {
	const status = typeof (error as any)?.getStatus === 'function' ? (error as any).getStatus() : (error as any)?.status;
	if (status === HttpStatus.UNAUTHORIZED) return new HttpException({ message }, HttpStatus.UNAUTHORIZED);
	return new Error(message);
}

/** [GARD] A contact's name as compared with a Hubstaff client's: case and spacing aside. */
export function contactNameKey(name: unknown): string {
	return String(name ?? '')
		.trim()
		.replace(/\s+/g, ' ')
		.toLocaleLowerCase('pl');
}

/** [GARD] The time slots of one week of a Hubstaff organization, read ahead by an update. */
interface HubstaffActivityWeek {
	start: moment.Moment;
	slots: IHubstaffTimeSlotActivity[];
}

/**
 * [GARD] The projects an update reads the tasks of: those with time in the weeks read, and those the run has just
 * created (a new project's tasks are read even before anyone works on them).
 */
export function projectsWorkedOn<T extends { sourceId?: unknown; createdAt?: Date | string | null }>(
	projectsMap: T[],
	weeks: Array<{ slots: Array<{ project_id?: unknown }> }>,
	runStartedAt: Date
): T[] {
	const worked = new Set<string>();
	for (const week of weeks) for (const slot of week.slots) worked.add(String((slot as any).project_id));
	return (projectsMap || []).filter(
		(project) =>
			worked.has(String(project.sourceId)) ||
			(!!project.createdAt && new Date(project.createdAt).getTime() >= runStartedAt.getTime())
	);
}

/** [GARD] A Hubstaff budget as a whole number (Gauzy's budget column is an integer; Hubstaff sends decimals). */
function wholeBudget(value: unknown): any {
	return value == null || isNaN(Number(value)) ? value : Math.round(Number(value));
}

/** [GARD] The time estimate of a Hubstaff task in seconds, under any of the names Hubstaff gives it (null for none). */
function estimateOf(task: Record<string, any>): number | null {
	for (const key of ['estimate', 'estimated_time', 'time_estimate', 'estimate_seconds', 'estimated_seconds']) {
		const value = task[key];
		if (typeof value === 'number' && value > 0) return Math.round(value);
		if (value && typeof value === 'object' && typeof value.seconds === 'number') return Math.round(value.seconds);
	}
	return null;
}

/** [GARD] The most pages one read of a Hubstaff list follows. */
const HUBSTAFF_MAX_PAGES = 1000;
/** [GARD] Hubstaff requests in flight at once, the least time between two, and how often one is tried. */
const HUBSTAFF_MAX_CONCURRENT = 1;
/** The spacing while Hubstaff has told nothing of its limit (HUBSTAFF_MIN_SPACING_MS overrides it). */
const HUBSTAFF_DEFAULT_SPACING_MS = 4000;
/**
 * The least spacing however much of the window is left (HUBSTAFF_FLOOR_SPACING_MS overrides it), and the most a told
 * limit sets. 1 s is at most 3600 requests an hour: if the headers tell a per-minute window while an hourly limit also
 * holds, going faster could earn a Cloudflare block of an hour.
 */
const HUBSTAFF_FLOOR_SPACING_MS = 1000;
const HUBSTAFF_CEIL_SPACING_MS = 60_000;
/** Requests of the window left unused, for the other callers of the same Hubstaff app. */
const HUBSTAFF_RATE_RESERVE = 5;
const HUBSTAFF_MAX_ATTEMPTS = 40;
const HUBSTAFF_TIMEOUT_MS = 60_000;
/** [GARD] How far before the last sync an update reads again: time added or edited late in Hubstaff. */
export const HUBSTAFF_UPDATE_MARGIN_MS = 48 * 3600_000;
/** [GARD] The gate of the Hubstaff requests and the locks of {@link HubstaffService.serial}, shared by the process. */
const hubstaffGate = {
	active: 0,
	queue: [] as Array<() => void>,
	last: 0,
	count: 0,
	/** The spacing in use: the default until Hubstaff's rate-limit headers tell how much of the window is left. */
	spacing: null as number | null
};

/** [GARD] The least spacing a told limit may set. */
function floorSpacingMs(): number {
	const configured = Number(process.env['HUBSTAFF_FLOOR_SPACING_MS']);
	return Number.isFinite(configured) && configured >= 0 ? configured : HUBSTAFF_FLOOR_SPACING_MS;
}

/** [GARD] The spacing while Hubstaff's headers tell nothing. */
function defaultSpacingMs(): number {
	const configured = Number(process.env['HUBSTAFF_MIN_SPACING_MS']);
	return Number.isFinite(configured) && configured >= 0 ? configured : HUBSTAFF_DEFAULT_SPACING_MS;
}

/** A header of an axios answer, whatever its case. */
function headerOf(headers: Record<string, unknown> | undefined | null, name: string): string | null {
	if (!headers) return null;
	const wanted = name.toLowerCase();
	const key = Object.keys(headers).find((candidate) => candidate.toLowerCase() === wanted);
	const value = key === undefined ? undefined : (headers as any)[key];
	return value == null ? null : String(Array.isArray(value) ? value[0] : value);
}

/**
 * [GARD] The spacing that spreads the requests left in Hubstaff's window (`X-Rate-Limit-Remaining`) over the time
 * until it resets (`X-Rate-Limit-Reset`: seconds, or the moment in epoch seconds), keeping a few for other callers.
 * Null when the answer does not carry them.
 */
export function spacingFromRateLimit(headers: Record<string, unknown> | undefined | null, now = Date.now()): number | null {
	const remainingHeader = headerOf(headers, 'x-rate-limit-remaining');
	const resetHeader = headerOf(headers, 'x-rate-limit-reset');
	// Both are needed: a window left without its reset (or the other way) tells no pace.
	if (!remainingHeader?.trim() || !resetHeader?.trim()) return null;
	const remaining = Number(remainingHeader);
	const reset = Number(resetHeader);
	if (!Number.isFinite(remaining) || !Number.isFinite(reset)) return null;
	const resetMs = reset > 1e9 ? reset * 1000 - now : reset * 1000;
	const floor = floorSpacingMs();
	if (resetMs <= 0) return floor;
	const spacing = resetMs / Math.max(1, remaining - HUBSTAFF_RATE_RESERVE);
	return Math.round(Math.min(HUBSTAFF_CEIL_SPACING_MS, Math.max(floor, spacing)));
}

/** [GARD] How long a 429 asks to wait (`Retry-After`: seconds or an HTTP date), in ms; null when it does not say. */
export function retryAfterMs(value: string | null | undefined, now = Date.now()): number | null {
	if (value == null || value === '') return null;
	const seconds = Number(value);
	if (Number.isFinite(seconds)) return Math.max(0, seconds * 1000);
	const at = Date.parse(value);
	return Number.isFinite(at) ? Math.max(0, at - now) : null;
}

/** [GARD] What an auto-sync does: the mode asked for, else HUBSTAFF_SYNC_MODE (`update` or `full`, the default). */
export function hubstaffSyncMode(requested?: string | null): 'full' | 'update' {
	const mode = requested || process.env['HUBSTAFF_SYNC_MODE'];
	return mode === 'update' ? 'update' : 'full';
}
const hubstaffLocks = new Map<string, Promise<void>>();

@Injectable()
export class HubstaffService {
	private readonly logger = new Logger(HubstaffService.name);

	constructor(
		private readonly _httpService: HttpService,
		private readonly _commandBus: CommandBus,
		private readonly _integrationTenantService: IntegrationTenantService,
		private readonly _integrationSettingService: IntegrationSettingService,
		private readonly _integrationMapService: IntegrationMapService,
		private readonly _roleService: RoleService,
		private readonly _organizationService: OrganizationService,
		private readonly _userService: UserService,
		private readonly _integrationService: IntegrationService,
		private readonly _integrationTenantSyncService: IntegrationTenantSyncService,
		/** [GARD] To extend an imported time log rather than add one over it (optional: absent in some tests). */
		@Optional() private readonly _timeLogService?: TimeLogService,
		/** [GARD] To match a Hubstaff client to the organization's contact of the same name (optional in tests). */
		@Optional() private readonly _organizationContactService?: OrganizationContactService
	) {}

	/**
	 * Fetch data from an external integration API using HTTP GET request.
	 *
	 * [GARD] Hubstaff API v2 is cursor-paginated (100 records a page by default), and most callers here read only the
	 * first page: an organization with more than 100 projects, clients or tasks lost the rest. When the caller does not
	 * page by itself (no `page_start_id` in the URL), `pagination.next_page_start_id` is followed and every array field
	 * of the answers is concatenated.
	 *
	 * @param {string} url - The URL to fetch data from.
	 * @param {string} token - Bearer token for authorization.
	 * @returns {Promise<any>} - A promise resolving to the fetched data.
	 */
	async fetchIntegration<T = any>(url: string, token: string): Promise<any> {
		if (/[?&]page_start_id=/.test(url)) {
			return await this.fetchIntegrationOnce<T>(url, token);
		}
		let merged: Record<string, any> | null = null;
		let nextPageStartId: string | number | null = null;
		for (let page = 0; page < HUBSTAFF_MAX_PAGES; page++) {
			const pageUrl = nextPageStartId
				? `${url}${url.includes('?') ? '&' : '?'}page_start_id=${encodeURIComponent(String(nextPageStartId))}`
				: url;
			const data: any = await this.fetchIntegrationOnce<T>(pageUrl, token);
			if (!data || typeof data !== 'object' || Array.isArray(data)) {
				return merged === null ? data : merged;
			}
			if (merged === null) {
				merged = { ...data };
			} else {
				for (const [key, value] of Object.entries(data)) {
					if (Array.isArray(value) && Array.isArray(merged[key])) {
						merged[key] = merged[key].concat(value);
					}
				}
			}
			const next = data.pagination?.next_page_start_id;
			if (!next || next === nextPageStartId) break;
			nextPageStartId = next;
		}
		if (merged?.['pagination']) delete merged['pagination'];
		return merged;
	}

	/**
	 * [GARD] Runs `fn` exclusively per lock name. Gauzy creates tasks and employees inside `Promise.all`, so concurrent
	 * inserts collided on the organization's task number (its unique constraint) and could create the same Hubstaff
	 * user twice.
	 */
	private async serial<R>(name: string, fn: () => Promise<R>): Promise<R> {
		const previous = hubstaffLocks.get(name) ?? Promise.resolve();
		let release!: () => void;
		const current = new Promise<void>((resolve) => (release = resolve));
		hubstaffLocks.set(
			name,
			previous.then(() => current)
		);
		await previous;
		try {
			return await fn();
		} finally {
			release();
		}
	}

	/**
	 * [GARD] Hubstaff (behind Cloudflare) answers 429 when Gauzy fires hundreds of requests at once. One request at a
	 * time, spaced by what Hubstaff's rate-limit headers leave ({@link spacingFromRateLimit}), or 4 s apart while they
	 * tell nothing; a 429, 502, 503 or 504 (or a network failure) is retried after the wait a 429 asks for
	 * (Retry-After), else a growing one, as a Cloudflare block can last about an hour.
	 */
	private async fetchIntegrationOnce<T>(url: string, token: string): Promise<T> {
		const gate = hubstaffGate;
		// A request that waits is handed the slot of the one that ends (see `finally`): none can slip in between.
		if (gate.active >= HUBSTAFF_MAX_CONCURRENT) {
			await new Promise<void>((resolve) => gate.queue.push(resolve));
		} else {
			gate.active++;
		}
		try {
			for (let attempt = 1; ; attempt++) {
				try {
					const wait = gate.last + (gate.spacing ?? defaultSpacingMs()) - Date.now();
					if (wait > 0) await new Promise((resolve) => setTimeout(resolve, wait));
					gate.last = Date.now();
					gate.count++;
					if (gate.count % 10 === 1) {
						this.logger.log(
							`Hubstaff GET #${gate.count} ${url.split('?')[0].replace(/^https?:\/\/[^/]+/, '')}`
						);
					}
					return await this.fetchIntegrationRaw<T>(url, token);
				} catch (error) {
					const status = typeof error?.getStatus === 'function' ? error.getStatus() : error?.status;
					if (![429, 502, 503, 504].includes(status) || attempt >= HUBSTAFF_MAX_ATTEMPTS) throw error;
					// The wait Hubstaff asks for (Retry-After), else a growing one.
					const asked = typeof error?.getResponse === 'function' ? error.getResponse()?.retryAfterMs : null;
					const waitMs =
						typeof asked === 'number'
							? Math.min(3_600_000, asked) + Math.floor(Math.random() * 1000)
							: Math.min(600_000, 30_000 * Math.pow(2, attempt - 1)) + Math.floor(Math.random() * 5000);
					this.logger.warn(
						`Hubstaff ${status} for ${url.split('?')[0]} - retry ${attempt}/${HUBSTAFF_MAX_ATTEMPTS - 1} in ${Math.round(waitMs / 1000)}s`
					);
					await new Promise((resolve) => setTimeout(resolve, waitMs));
				}
			}
		} finally {
			const next = gate.queue.shift();
			if (next) next();
			else gate.active--;
		}
	}

	/** [GARD] Spaces the next requests by what Hubstaff's answer tells of its rate limit (when it tells). */
	private noteRateLimit(headers: Record<string, unknown> | undefined | null): void {
		const spacing = spacingFromRateLimit(headers);
		if (spacing === null) return;
		if (hubstaffGate.spacing !== spacing && hubstaffGate.count % 50 === 1) {
			this.logger.log(`Hubstaff rate limit: ${headerOf(headers, 'x-rate-limit-remaining')} left, spacing ${spacing} ms`);
		}
		hubstaffGate.spacing = spacing;
	}

	/** One GET of the Hubstaff API, with a timeout: a hung connection used to hold the single slot forever. */
	private fetchIntegrationRaw<T>(url: string, token: string): Promise<T> {
		const headers = {
			Authorization: `Bearer ${token}`
		};
		return firstValueFrom(
			this._httpService.get(url, { headers, timeout: HUBSTAFF_TIMEOUT_MS }).pipe(
				catchError((error: AxiosError<any>) => {
					const response: AxiosResponse<any> = error.response;
					this.noteRateLimit(response?.headers as never);
					// A network failure or a timeout has no answer: it is retried as a 503.
					const status = response?.status ?? HttpStatus.SERVICE_UNAVAILABLE;
					this.logger.warn(
						`Hubstaff GET failed (${status}${response ? '' : ' ' + (error.code || error.message)}) ${url.split('?')[0]} ${
							response ? JSON.stringify(response.data).slice(0, 300) : ''
						}`
					);

					/** Handle hubstaff http exception */
					throw new HttpException(
						{ message: error.message, retryAfterMs: retryAfterMs(headerOf(response?.headers as never, 'retry-after')) },
						status
					);
				}),
				map((response: AxiosResponse<T>) => {
					this.noteRateLimit(response.headers as never);
					return response.data;
				})
			)
		);
	}

	/**
	 * Refresh the access token for the specified integration.
	 *
	 * @param integrationId The ID of the integration.
	 * @returns The new tokens.
	 */
	async refreshToken(integrationId: ID): Promise<IHubstaffAccessTokenResponse> {
		const settings = await this._integrationSettingService.find({
			where: {
				integration: { id: integrationId },
				integrationId
			}
		});
		const headers = {
			'Content-Type': 'application/x-www-form-urlencoded'
		};

		const urlParams = new URLSearchParams();

		const { client_id, client_secret, refresh_token } = settings.reduce(
			(prev, current) => {
				return {
					...prev,
					client_id: current.settingsName === 'client_id' ? current.settingsValue : prev.client_id,
					client_secret:
						current.settingsName === 'client_secret' ? current.settingsValue : prev.client_secret,
					refresh_token: current.settingsName === 'refresh_token' ? current.settingsValue : prev.refresh_token
				};
			},
			{
				client_id: '',
				client_secret: '',
				refresh_token: ''
			}
		);
		urlParams.append('grant_type', 'refresh_token');
		urlParams.append('refresh_token', refresh_token);
		urlParams.append('client_id', client_id);
		urlParams.append('client_secret', client_secret);

		try {
			const tokens$ = this._httpService
				.post(`${HUBSTAFF_AUTHORIZATION_URL}/access_tokens`, urlParams, {
					headers
				})
				.pipe(map((response: AxiosResponse<any>) => response.data));
			const tokens = await lastValueFrom(tokens$);

			// Validate BEFORE persisting: a malformed upstream payload would otherwise overwrite the
			// stored credentials with `undefined` and return a response that does not satisfy
			// IHubstaffAccessTokenResponse, leaving the integration silently unauthenticated.
			if (typeof tokens?.access_token !== 'string' || !tokens.access_token.trim()) {
				throw new BadRequestException('Hubstaff did not return a valid access token');
			}

			const settingsDto = settings.map((setting) => {
				if (setting.settingsName === 'access_token') {
					setting.settingsValue = tokens.access_token;
				}

				if (setting.settingsName === 'refresh_token' && typeof tokens.refresh_token === 'string' && tokens.refresh_token.trim()) {
					// Only rotate the stored refresh token when the provider actually returned one —
					// Hubstaff omits it on some responses, and blanking it would break every later refresh.
					setting.settingsValue = tokens.refresh_token;
				}

				return setting;
			}) as DeepPartial<IIntegrationSetting>;

			// [GARD] `create(settingsDto)` was given the array of settings, which this ORM path inserts as ONE row
			// with no `settingsName`: the insert failed, and the tokens Hubstaff had just rotated were lost (the old
			// refresh token revoked, the new one never stored). Each rotated value is written to its own row instead.
			const rotated = (settingsDto as unknown as IIntegrationSetting[]).filter(
				(setting) =>
					setting.settingsName === 'access_token' ||
					(setting.settingsName === 'refresh_token' && setting.settingsValue === tokens.refresh_token)
			);
			try {
				for (const setting of rotated) {
					await this._integrationSettingService.update(setting.id as string, {
						settingsValue: setting.settingsValue
					} as never);
				}
			} catch (saveError) {
				this.logger.error(
					`Hubstaff gave new tokens for integration ${integrationId}, but they could not be saved: ${
						(saveError as Error)?.message
					}. The integration may need to be authorized again.`
				);
				throw saveError;
			}
			// The client only needs the (short-lived) access token to keep calling the API; the refresh
			// token is a long-lived credential and stays server-side (GHSA-3rqg-gpm9-gx84 class).
			const { access_token, token_type, expires_in, scope } = tokens ?? {};
			return { access_token, token_type, expires_in, scope };
		} catch (error) {
			throw new BadRequestException(error);
		}
	}

	/**
	 * Retrieve the Hubstaff access token for a given integration.
	 *
	 * @param integrationId The ID of the integration.
	 * @returns The integration setting containing the access token.
	 * @throws NotFoundException if the access token is not found.
	 */
	async getHubstaffToken(integrationId: ID): Promise<IIntegrationSetting> {
		try {
			return await this._integrationSettingService.findOneByWhereOptions({
				integration: { id: integrationId },
				integrationId,
				settingsName: 'access_token'
			});
		} catch (error) {
			throw new NotFoundException(`Access token for integration ID ${integrationId} not found`);
		}
	}

	/**
	 * Adds a new Hubstaff integration.
	 *
	 * @param body The input data for creating a Hubstaff integration.
	 * @returns The created or updated integration tenant.
	 */
	async addIntegration(body: ICreateHubstaffIntegrationInput): Promise<IIntegrationTenant> {
		const tenantId = RequestContext.currentTenantId();
		const { client_id, client_secret, code, redirect_uri, organizationId } = body;

		// Prepare URL search parameters for the Hubstaff token request.
		const urlParams = new URLSearchParams();
		urlParams.append('client_id', client_id);
		urlParams.append('code', code);
		urlParams.append('grant_type', 'authorization_code');
		urlParams.append('redirect_uri', redirect_uri);
		urlParams.append('client_secret', client_secret);

		// Find the integration by provider.
		const integration = await this._integrationService.findOneByOptions({
			where: { provider: IntegrationEnum.HUBSTAFF }
		});

		// Map project-tied entities with organization and tenant IDs.
		const tiedEntities = PROJECT_TIED_ENTITIES.map((entity) => ({
			...entity,
			organizationId,
			tenantId
		}));

		const entitySettings = DEFAULT_ENTITY_SETTINGS.map((settingEntity) => {
			if (settingEntity.entity === IntegrationEntity.PROJECT) {
				return {
					...settingEntity,
					tiedEntities
				};
			}
			return {
				...settingEntity,
				organizationId,
				tenantId
			};
		}) as IIntegrationEntitySetting[];

		const tokens$ = this._httpService
			.post(`${HUBSTAFF_AUTHORIZATION_URL}/access_tokens`, urlParams, {
				headers: {
					'Content-Type': 'application/x-www-form-urlencoded'
				}
			})
			.pipe(
				switchMap(({ data }) =>
					this._commandBus.execute(
						new IntegrationTenantUpdateOrCreateCommand(
							{
								name: IntegrationEnum.HUBSTAFF,
								integration: { provider: IntegrationEnum.HUBSTAFF },
								tenantId,
								organizationId
							},
							{
								name: IntegrationEnum.HUBSTAFF,
								integration,
								organizationId,
								tenantId,
								entitySettings: entitySettings,
								settings: [
									{
										settingsName: 'client_id',
										settingsValue: client_id
									},
									{
										settingsName: 'client_secret',
										settingsValue: client_secret
									},
									{
										settingsName: 'access_token',
										settingsValue: data.access_token
									},
									{
										settingsName: 'refresh_token',
										settingsValue: data.refresh_token
									}
								].map((setting) => ({
									...setting,
									tenantId,
									organizationId
								}))
							}
						)
					)
				),
				catchError((error) => {
					throw new BadRequestException(error);
				})
			);

		return await lastValueFrom(tokens$);
	}

	/**
	 * Fetches and returns a list of organizations from Hubstaff.
	 *
	 * @param {string} token - The access token for authentication with the Hubstaff API.
	 * @returns {Promise<IHubstaffOrganization[]>} - A promise that resolves to an array of Hubstaff organizations.
	 * @throws {Error} - Throws an error if the fetch operation fails.
	 */
	async fetchOrganizations(token: string): Promise<IHubstaffOrganization[]> {
		try {
			const response = await this.fetchIntegration<IHubstaffOrganizationsResponse>('organizations', token);
			const { organizations } = response;
			return organizations;
		} catch (error) {
			console.error('Failed to fetch Hubstaff organizations:', error);
			throw hubstaffFailure(error, 'Unable to fetch organizations from Hubstaff');
		}
	}

	/**
	 * Fetches and returns a list of projects for a specified organization from Hubstaff.
	 *
	 * @param {object} params - The parameters object.
	 * @param {string} params.organizationId - The ID of the organization.
	 * @param {string} params.token - The access token for authentication with the Hubstaff API.
	 * @returns {Promise<IHubstaffProject[]>} - A promise that resolves to an array of Hubstaff projects.
	 * @throws {Error} - Throws an error if the fetch operation fails.
	 */
	async fetchOrganizationProjects({
		organizationId,
		token
	}: {
		organizationId: string;
		token: string;
	}): Promise<IHubstaffProject[]> {
		try {
			const response = await this.fetchIntegration<IHubstaffProjectsResponse>(
				`organizations/${organizationId}/projects?status=all&include=clients`,
				token
			);
			const { projects } = response;
			return projects;
		} catch (error) {
			console.error('Failed to fetch Hubstaff projects:', error);
			throw hubstaffFailure(error, 'Unable to fetch projects from Hubstaff');
		}
	}

	/**
	 * Syncs projects from a third-party integration with the local system.
	 *
	 * @param {object} params - The parameters object.
	 * @param {string} params.integrationId - The ID of the integration.
	 * @param {string} params.organizationId - The ID of the organization.
	 * @param {Array<{ sourceId: string }>} params.projects - The list of projects to sync, each containing a sourceId.
	 * @param {string} params.token - The access token for authentication with the Hubstaff API.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to an array of integration maps.
	 * @throws {HttpException} - Throws an HTTP exception if the sync operation fails.
	 * @returns
	 */
	async syncProjects({
		integrationId,
		organizationId,
		projects,
		token
	}: {
		integrationId: string;
		organizationId: string;
		projects: Array<{ sourceId: string; full?: any }>;
		token: string;
	}): Promise<IIntegrationMap[]> {
		try {
			const tenantId = RequestContext.currentTenantId();
			return await Promise.all(
				projects.map(async ({ sourceId, full }) => {
					// [GARD] A project read with its organization's list is not read again.
					const { project } = full
						? { project: full }
						: await this.fetchIntegration<IHubstaffProjectResponse>(`projects/${sourceId}`, token);

					/** Third Party Organization Project Map */
					return await this._commandBus.execute(
						new IntegrationMapSyncProjectCommand({
							entity: {
								name: project.name,
								description: project.description,
								billable: project.billable,
								public: true,
								billing: ProjectBillingEnum.RATE,
								currency: env.defaultCurrency as CurrenciesEnum,
								organizationId,
								tenantId,
								/** Set Project Budget Here */
								...(project.budget
									? {
											budgetType: project.budget.type || OrganizationProjectBudgetTypeEnum.COST,
											startDate: project.budget.start_date || null,
											budget: wholeBudget(
												project.budget[project.budget.type || OrganizationProjectBudgetTypeEnum.COST]
											)
									  }
									: {})
							},
							sourceId,
							integrationId,
							organizationId,
							tenantId
						})
					);
				})
			);
		} catch (error) {
			console.log(
				`Error while syncing ${IntegrationEntity.PROJECT} entity for organization (${organizationId}): %s`,
				error?.message
			);
			throw new HttpException({ message: error?.message, error }, HttpStatus.BAD_REQUEST);
		}
	}

	/**
	 * Syncs organizations from a third-party integration with the local system.
	 *
	 * @param {object} params - The parameters object.
	 * @param {string} params.integrationId - The ID of the integration.
	 * @param {string} params.organizationId - The ID of the local organization.
	 * @param {Array<{ sourceId: string }>} params.organizations - The list of organizations to sync, each containing a sourceId.
	 * @param {string} params.token - The access token for authentication with the Hubstaff API.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to an array of integration maps.
	 * @throws {HttpException} - Throws an HTTP exception if the sync operation fails.
	 */
	async syncOrganizations({
		integrationId,
		organizationId,
		organizations,
		token
	}: {
		integrationId: string;
		organizationId: string;
		organizations: Array<{ sourceId: string }>;
		token: string;
	}): Promise<IIntegrationMap[]> {
		try {
			const tenantId = RequestContext.currentTenantId();
			return await Promise.all(
				organizations.map(async ({ sourceId }) => {
					// [GARD] A Hubstaff organization synced before keeps its first map, whatever organization is selected
					// in the webapp: the lookup used to be scoped by the selected one, so a sync started from another
					// organization created a second Gauzy organization (and imported everything into it). Its Gauzy
					// organization is not updated either: Hubstaff's name and the API's default currency (USD) used to
					// overwrite the organization's own settings (its PLN).
					const mapped = await this._integrationMapService
						.find({
							where: { entity: IntegrationEntity.ORGANIZATION, sourceId, integrationId, tenantId },
							order: { createdAt: 'ASC' },
							take: 1
						} as never)
						.catch(() => [] as IIntegrationMap[]);
					if (mapped?.length) return mapped[0];

					const { organization } = await this.fetchIntegration<IHubstaffProjectResponse>(
						`organizations/${sourceId}`,
						token
					);
					/** Third Party Organization Map */
					return await this._commandBus.execute(
						new IntegrationMapSyncOrganizationCommand({
							entity: {
								name: organization.name,
								isActive: organization.status === 'active',
								currency: env.defaultCurrency as CurrenciesEnum
							},
							sourceId,
							integrationId,
							organizationId,
							tenantId
						})
					);
				})
			);
		} catch (error) {
			console.log(
				`Error while syncing ${IntegrationEntity.ORGANIZATION} entity (${organizationId}): %s`,
				error?.message
			);
			throw new HttpException({ message: error?.message, error }, HttpStatus.BAD_REQUEST);
		}
	}

	/**
	 * Syncs clients from a third-party integration with the local system.
	 *
	 * @param {object} params - The parameters object.
	 * @param {string} params.integrationId - The ID of the integration.
	 * @param {string} params.organizationId - The ID of the local organization.
	 * @param {Array<{ id: string, name: string, emails: string[], phone: string, budget?: any }>} params.clients - The list of clients to sync.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to an array of integration maps.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	async syncClients({
		integrationId,
		organizationId,
		clients
	}: {
		integrationId: string;
		organizationId: string;
		clients: Array<{ id: string; name: string; emails: string[]; phone: string; budget?: any }>;
	}): Promise<IIntegrationMap[]> {
		try {
			// [GARD] The organization's contacts by name: a Hubstaff client with no map yet is matched to the contact of
			// its name (the contacts were entered in Gauzy before the clients were ever synced), and created only when
			// there is none, so a sync does not add every client a second time.
			const contactsByName = new Map<string, Promise<any>>();
			if (this._organizationContactService) {
				const contacts = await this._organizationContactService
					.find({ where: { organizationId } } as never)
					.catch(() => [] as any[]);
				for (const contact of contacts || []) {
					const key = contactNameKey(contact?.name);
					if (key && !contactsByName.has(key)) contactsByName.set(key, Promise.resolve(contact));
				}
			}
			return await Promise.all(
				clients.map(async ({ id, name, emails, phone, budget = {} as any }) => {
					const { record } = await this._integrationMapService.findOneOrFailByOptions({
						where: {
							sourceId: id,
							entity: IntegrationEntity.CLIENT,
							organizationId
						}
					});
					if (record) {
						return record;
					}

					/**
					 * Set Client Budget Here
					 */
					let clientBudget = {};
					if (isNotEmpty(budget)) {
						clientBudget['budgetType'] = budget.type || OrganizationContactBudgetTypeEnum.COST;
						clientBudget['budget'] = wholeBudget(budget[clientBudget['budgetType']]);
					}

					const key = contactNameKey(name);
					let contact$ = key ? contactsByName.get(key) : undefined;
					if (!contact$) {
						contact$ = this._commandBus.execute(
							new OrganizationContactCreateCommand({
								name,
								organizationId,
								primaryEmail: emails?.[0],
								primaryPhone: phone,
								contactType: ContactType.CLIENT,
								...clientBudget
							})
						);
						// A client named twice in one run is created once.
						if (key) contactsByName.set(key, contact$);
					}
					const gauzyClient = await contact$;
					return await this._commandBus.execute(
						new IntegrationMapSyncEntityCommand({
							gauzyId: gauzyClient.id,
							integrationId,
							sourceId: id,
							entity: IntegrationEntity.CLIENT,
							organizationId
						})
					);
				})
			);
		} catch (error) {
			throw new BadRequestException(error, `Can\'t sync ${IntegrationEntity.CLIENT}`);
		}
	}

	/**
	 * Syncs screenshots from a third-party integration using timeslot with the local system.
	 *
	 * @param {object} params - The parameters object.
	 * @param {string} params.integrationId - The ID of the integration.
	 * @param {Array<any>} params.screenshots - The list of screenshots to sync.
	 * @param {string} params.token - The access token for authentication with the Hubstaff API.
	 * @param {string} params.organizationId - The ID of the local organization.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to an array of integration maps.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	async syncScreenshots({
		integrationId,
		screenshots,
		token,
		organizationId
	}: {
		integrationId: string;
		screenshots: Array<any>;
		token: string;
		organizationId: string;
	}): Promise<IIntegrationMap[]> {
		try {
			let integratedScreenshots: IIntegrationMap[] = [];
			for await (const screenshot of screenshots) {
				const { id, user_id } = screenshot;
				const employee = await this._getEmployeeByHubstaffUserId(user_id, token, integrationId, organizationId);
				integratedScreenshots.push(
					await this._commandBus.execute(
						new IntegrationMapSyncScreenshotCommand({
							entity: {
								employeeId: employee ? employee.gauzyId : null,
								...screenshot
							},
							sourceId: id,
							integrationId,
							organizationId
						})
					)
				);
			}
			return integratedScreenshots;
		} catch (error) {
			console.error(`Error syncing screenshots:`, error.message);
			throw new BadRequestException(`Can't sync ${IntegrationEntity.SCREENSHOT}`, error.message);
		}
	}

	/**
	 * Syncs tasks from a third-party integration with the local system.
	 *
	 * @param {object} params - The parameters object.
	 * @param {string} params.integrationId - The ID of the integration.
	 * @param {string} params.projectId - The ID of the project to which the tasks belong.
	 * @param {Array<any>} params.tasks - The list of tasks to sync.
	 * @param {string} params.organizationId - The ID of the local organization.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to an array of integration maps.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	async syncTasks({
		integrationId,
		projectId,
		tasks,
		organizationId
	}: {
		integrationId: ID;
		projectId: ID;
		tasks: Array<any>;
		organizationId: string;
	}): Promise<IIntegrationMap[]> {
		try {
			// Get current tenant ID from the request context
			const tenantId = RequestContext.currentTenantId();

			return await Promise.all(
				tasks.map(async (task) => {
					const { summary: title, details = null, id, status } = task;
					// [GARD] A task Hubstaff gives no due date keeps none (upstream set "in two weeks").
					const due_at = task.due_at || null;
					const estimate = estimateOf(task);

					// Step 1: Execute a command to initiate the synchronization process
					const triggeredEvent = false;
					// [GARD] One task at a time: tasks created at once collided on the organization's task number.
					return await this.serial('task', () => this._commandBus.execute(
						new IntegrationMapSyncTaskCommand(
							{
								entity: {
									title,
									projectId,
									description: details,
									status: status.charAt(0).toUpperCase() + status.slice(1),
									dueDate: due_at,
									...(estimate ? { estimate } : {}),
									organizationId,
									tenantId
								},
								sourceId: id,
								integrationId,
								organizationId,
								tenantId
							},
							triggeredEvent
						)
					));
				})
			);
		} catch (error) {
			throw new BadRequestException(error, `Can\'t sync ${IntegrationEntity.TASK}`);
		}
	}

	/**
	 * Retrieves an employee entity by their user ID from a third-party integration.
	 *
	 * @param {string} user_id - The ID of the employee in the third-party integration (Hubstaff).
	 * @param {string} token - The access token for authentication with the Hubstaff API.
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} organizationId - The ID of the local organization.
	 * @returns {Promise<any>} - A promise that resolves to the found employee entity.
	 */
	private async _getEmployeeByHubstaffUserId(
		user_id: string,
		token: string,
		integrationId: string,
		organizationId: string
	) {
		// [GARD] One person at a time: the same Hubstaff user looked up at once was created twice.
		return await this.serial('employee', () =>
			this._getEmployeeByHubstaffUserIdUnlocked(user_id, token, integrationId, organizationId)
		);
	}

	private async _getEmployeeByHubstaffUserIdUnlocked(
		user_id: string,
		token: string,
		integrationId: string,
		organizationId: string
	) {
		try {
			const tenantId = RequestContext.currentTenantId();
			return await this._integrationMapService.findOneByOptions({
				where: {
					sourceId: user_id,
					entity: IntegrationEntity.EMPLOYEE,
					organizationId,
					tenantId
				}
			});
		} catch (error) {
			// If employee is not found in local database, handle the scenario
			return await this._handleEmployee({
				user_id,
				token,
				integrationId,
				organizationId
			});
		}
	}

	/**
	 * Syncs time slot activities from Hubstaff with the local system.
	 *
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} organizationId - The ID of the local organization.
	 * @param {IIntegrationMap} employee - The mapped employee entity from Hubstaff to the local system.
	 * @param {IHubstaffTimeSlotActivity[]} timeSlots - The list of time slot activities to sync.
	 * @returns {Promise<any[]>} - A promise that resolves to an array of mapped time slot activities.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	async syncTimeSlots(
		integrationId: string,
		organizationId: string,
		employee: IIntegrationMap,
		timeSlots: IHubstaffTimeSlotActivity[]
	): Promise<any> {
		try {
			// Wait for every slot mapping. `Array.filter` does not await its callback: the promise it got was
			// always truthy, so every slot was kept, the mappings ran unawaited after the time log was saved,
			// and their failures escaped this try / catch as unhandled rejections.
			// A failed mapping is logged, and its slot is still submitted with the time log, as it always was:
			// the mapping only records the Hubstaff slot id, while the activity (keyboard, mouse, overall)
			// travels in the time log. Dropping the slot would replace its activity with a blank slot, and
			// since the time log is then mapped as imported, the next sync would not bring it back.
			const mapped = await Promise.allSettled(
				timeSlots.map((timeslot: IHubstaffTimeSlotActivity) =>
					this._commandBus.execute(
						new IntegrationMapSyncTimeSlotCommand({
							entity: {
								...timeslot,
								employeeId: employee.gauzyId
							},
							sourceId: timeslot.id.toString(),
							integrationId,
							organizationId
						})
					)
				)
			);
			mapped.forEach((result, index) => {
				if (result.status === 'rejected') {
					console.error(`Error syncing Hubstaff time slot ${timeSlots[index].id}:`, result.reason?.message);
				}
			});
			return timeSlots.map(({ keyboard, mouse, overall, tracked, time_slot }) => ({
				keyboard,
				mouse,
				overall,
				duration: tracked,
				startedAt: time_slot
			}));
		} catch (error) {
			throw new BadRequestException(error, `Can\'t sync ${IntegrationEntity.TIME_SLOT}`);
		}
	}

	/**
	 * Syncs time logs from Hubstaff with the local system.
	 *
	 * @param {any[]} timeLogs - The list of time logs to sync.
	 * @param {string} token - The access token for authentication with Hubstaff API.
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} organizationId - The ID of the local organization.
	 * @param {string} projectId - The ID of the project related to the time logs.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to an array of integrated time logs.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	async syncTimeLogs(
		timeLogs: any,
		token: string,
		integrationId: string,
		organizationId: string,
		projectId: string
	): Promise<IIntegrationMap[]> {
		try {
			let integratedTimeLogs: IIntegrationMap[] = [];
			const tenantId = RequestContext.currentTenantId();

			for await (const timeLog of timeLogs) {
				const { id, user_id, task_id, logType, startedAt, stoppedAt, timeSlots } = timeLog;
				const employee = await this._getEmployeeByHubstaffUserId(user_id, token, integrationId, organizationId);
				const { record } = await this._integrationMapService.findOneOrFailByOptions({
					where: {
						sourceId: task_id,
						entity: IntegrationEntity.TASK,
						organizationId,
						tenantId
					}
				});
				const syncTimeSlots = await this.syncTimeSlots(integrationId, organizationId, employee, timeSlots);
				// [GARD] A session imported before, that has grown since (or was cut by the edge of an update's
				// range), extends its time log: a second log over the same time would count it twice.
				const extended = await this.extendImportedTimeLog({
					sourceId: id,
					employeeId: employee.gauzyId,
					projectId,
					taskId: record ? record.gauzyId : null,
					startedAt,
					stoppedAt,
					integrationId,
					organizationId,
					tenantId
				});
				if (extended) {
					integratedTimeLogs.push(extended);
					continue;
				}
				integratedTimeLogs.push(
					await this._commandBus.execute(
						new IntegrationMapSyncTimeLogCommand({
							entity: {
								projectId,
								employeeId: employee.gauzyId,
								taskId: record ? record.gauzyId : null,
								logType,
								startedAt,
								stoppedAt,
								source: TimeLogSourceEnum.HUBSTAFF,
								organizationId,
								tenantId,
								timeSlots: syncTimeSlots
							},
							sourceId: id,
							integrationId,
							organizationId
						})
					)
				);
			}
			return integratedTimeLogs;
		} catch (error) {
			throw new BadRequestException(error, `Can\'t sync ${IntegrationEntity.TIME_LOG}`);
		}
	}

	/**
	 * [GARD] The time log of a session is mapped by the id of its last slot, and a mapped log is never updated: a
	 * session that grew after its import (or that an update's range cut) came back under a new id and was imported a
	 * second time over the first. A time log imported from Hubstaff for the same person and project that overlaps (or
	 * touches) the new one is extended to cover both, and the new id is mapped to it. The task is not compared: Hubstaff
	 * may name another task (or one) for a session imported before, and a person works one task at a time. The log
	 * takes Hubstaff's task when it had none, or when the new session covers it whole (the same session, renamed).
	 *
	 * @returns The map of the extended log, or null when there is none to extend (the log is created as before).
	 */
	private async extendImportedTimeLog(input: {
		sourceId: unknown;
		employeeId: ID;
		projectId: ID;
		taskId: ID | null;
		startedAt: Date;
		stoppedAt: Date;
		integrationId: string;
		organizationId: string;
		tenantId: ID;
	}): Promise<IIntegrationMap | null> {
		const repository = this._timeLogService?.typeOrmTimeLogRepository;
		if (!repository || !input.employeeId || !input.startedAt || !input.stoppedAt) return null;
		const { sourceId, employeeId, projectId, taskId, integrationId, organizationId, tenantId } = input;
		// A source id mapped already is the sync handler's (it leaves its log as it is).
		const mapped = await this._integrationMapService
			.findOneByWhereOptions({
				entity: IntegrationEntity.TIME_LOG,
				sourceId: sourceId as never,
				integrationId,
				organizationId,
				tenantId
			})
			.catch(() => null);
		if (mapped) return null;

		const startedAt = new Date(input.startedAt);
		const stoppedAt = new Date(input.stoppedAt);
		const query = repository
			.createQueryBuilder('log')
			.where('log.tenantId = :tenantId', { tenantId })
			.andWhere('log.organizationId = :organizationId', { organizationId })
			.andWhere('log.employeeId = :employeeId', { employeeId })
			.andWhere('log.projectId = :projectId', { projectId })
			.andWhere('log.source = :source', { source: TimeLogSourceEnum.HUBSTAFF })
			.andWhere('log.startedAt <= :stoppedAt AND log.stoppedAt >= :startedAt', { startedAt, stoppedAt })
			.orderBy('log.startedAt', 'ASC');
		const existing = await query.getOne();
		if (!existing) return null;

		const oldFrom = new Date(existing.startedAt).getTime();
		const oldTo = new Date(existing.stoppedAt).getTime();
		const from = new Date(Math.min(oldFrom, startedAt.getTime()));
		const to = new Date(Math.max(oldTo, stoppedAt.getTime()));
		const changes: Record<string, unknown> = {};
		if (from.getTime() !== oldFrom || to.getTime() !== oldTo) Object.assign(changes, { startedAt: from, stoppedAt: to });
		const coversWhole = startedAt.getTime() <= oldFrom && stoppedAt.getTime() >= oldTo;
		if (taskId && existing.taskId !== taskId && (!existing.taskId || coversWhole)) changes['taskId'] = taskId;
		if (Object.keys(changes).length) {
			await repository.update({ id: existing.id, tenantId } as never, changes as never);
		}
		return await this._commandBus.execute(
			new IntegrationMapSyncEntityCommand({
				entity: IntegrationEntity.TIME_LOG,
				gauzyId: existing.id,
				sourceId: sourceId as never,
				integrationId,
				organizationId,
				tenantId
			})
		);
	}

	/**
	 * Syncs an employee from a third-party integration with the local system.
	 *
	 * @param {object} params - The parameters object.
	 * @param {string} params.integrationId - The ID of the integration.
	 * @param {object} params.user - The user object representing the employee from the third-party integration.
	 * @param {string} params.organizationId - The ID of the local organization.
	 * @returns {Promise<any>} - A promise that resolves to the synchronized employee entity.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	async syncEmployee({
		integrationId,
		user,
		organizationId
	}: {
		integrationId: string;
		user: any; // Define the type of `user` object based on your schema
		organizationId: string;
	}): Promise<any> {
		try {
			const tenantId = RequestContext.currentTenantId();
			const { record } = await this._userService.findOneOrFailByOptions({
				where: {
					email: user.email,
					tenantId
				}
			});
			let employee;
			if (record) {
				employee = await this._commandBus.execute(new EmployeeGetCommand({ where: { userId: record.id } }));
			} else {
				const [role, organization] = await Promise.all([
					await this._roleService.findOneByOptions({
						where: {
							name: RolesEnum.EMPLOYEE,
							tenantId
						}
					}),
					await this._organizationService.findOneByOptions({
						where: {
							id: organizationId,
							tenantId
						}
					})
				]);
				const [firstName, lastName] = user.name.split(' ');
				const isActive = user.status === 'active' ? true : false;
				employee = await this._commandBus.execute(
					new EmployeeCreateCommand({
						user: {
							email: user.email,
							firstName,
							lastName,
							role,
							tags: null,
							tenantId,
							preferredComponentLayout: ComponentLayoutStyleEnum.TABLE,
							thirdPartyId: user.id
						},
						password: env.defaultIntegratedUserPass,
						organization,
						startedWorkOn: new Date(moment().format('YYYY-MM-DD HH:mm:ss')),
						isActive,
						tenantId
					})
				);
			}
			return await this._commandBus.execute(
				new IntegrationMapSyncEntityCommand({
					gauzyId: employee.id,
					integrationId,
					sourceId: user.id,
					entity: IntegrationEntity.EMPLOYEE,
					organizationId
				})
			);
		} catch (error) {
			throw new BadRequestException(error, `Can\'t sync ${IntegrationEntity.EMPLOYEE}`);
		}
	}

	/**
	 * Handles synchronization of an employee from a third-party integration with the local system.
	 *
	 * @param {object} params - The parameters object.
	 * @param {string} params.user_id - The ID of the user in the third-party integration.
	 * @param {string} params.integrationId - The ID of the integration.
	 * @param {string} params.token - The access token for authentication with the third-party API.
	 * @param {string} params.organizationId - The ID of the local organization.
	 * @returns {Promise<any>} - A promise that resolves to the synchronized employee entity.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	private async _handleEmployee({
		user_id,
		integrationId,
		token,
		organizationId
	}: {
		user_id: string;
		integrationId: string;
		token: string;
		organizationId: string;
	}): Promise<any> {
		try {
			const { user } = await this.fetchIntegration(`users/${user_id}`, token);
			return await this.syncEmployee({
				integrationId,
				user,
				organizationId
			});
		} catch (error) {
			throw new BadRequestException(error, `Can\'t handle ${IntegrationEntity.EMPLOYEE}`);
		}
	}

	/**
	 * Handles synchronization of projects from a third-party integration with the local system.
	 *
	 * @param {string} sourceId - The ID of the organization in the third-party integration.
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} gauzyId - The ID of the local organization in Gauzy.
	 * @param {string} token - The access token for authentication with the third-party API.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to the synchronized projects.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	private async _handleProjects(
		sourceId: string,
		integrationId: string,
		gauzyId: string,
		token: string
	): Promise<IIntegrationMap[]> {
		try {
			// [GARD] Only the active Hubstaff projects are synced (with their tasks, time and activity); each is passed
			// on whole, so it is not read again.
			const { projects } = await this.fetchIntegration(`organizations/${sourceId}/projects?status=active`, token);
			const projectMap = projects
				.filter((full) => !full.status || full.status === 'active')
				.map((full) => ({
					name: full.name,
					sourceId: full.id,
					billable: full.billable,
					description: full.description,
					full
				}));
			return await this.syncProjects({
				integrationId,
				organizationId: gauzyId,
				projects: projectMap,
				token
			});
		} catch (error) {
			throw new BadRequestException(`Can\'t handle ${IntegrationEntity.PROJECT}`);
		}
	}

	/**
	 * Handles synchronization of clients from a third-party integration with the local system.
	 *
	 * @param {string} sourceId - The ID of the organization in the third-party integration.
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} gauzyId - The ID of the local organization in Gauzy.
	 * @param {string} token - The access token for authentication with the third-party API.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to the synchronized clients.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	private async _handleClients(
		sourceId: string,
		integrationId: string,
		gauzyId: string,
		token: string
	): Promise<IIntegrationMap[]> {
		try {
			const { clients } = await this.fetchIntegration(`organizations/${sourceId}/clients?status=active`, token);
			return await this.syncClients({
				integrationId,
				organizationId: gauzyId,
				clients
			});
		} catch (error) {
			throw new BadRequestException(error, `Can\'t handle ${IntegrationEntity.CLIENT}`);
		}
	}

	/**
	 * Handles synchronization of tasks from a third-party integration with the local system.
	 *
	 * @param {any[]} projectsMap - Array of projects mapped with sourceId and gauzyId.
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} token - The access token for authentication with the third-party API.
	 * @param {string} gauzyId - The ID of the local organization in Gauzy.
	 * @returns {Promise<IIntegrationMap[][]>} - A promise that resolves to an array of synchronized tasks.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	private async _handleTasks(
		projectsMap: any[],
		integrationId: string,
		token: string,
		gauzyId: string
	): Promise<IIntegrationMap[][]> {
		try {
			const tasksMap = await Promise.all(
				projectsMap.map(async (project) => {
					const { tasks } = await this.fetchIntegration(`projects/${project.sourceId}/tasks`, token);
					return await this.syncTasks({
						integrationId,
						tasks,
						projectId: project.gauzyId,
						organizationId: gauzyId
					});
				})
			);
			return tasksMap;
		} catch (error) {
			throw new BadRequestException(error, `Can\'t handle ${IntegrationEntity.TASK}`);
		}
	}

	/**
	 * Sync URL activities from a third-party integration with the local system.
	 *
	 * @param {object} param0 - Parameters for synchronization.
	 * @param {string} param0.integrationId - The ID of the integration.
	 * @param {string} param0.projectId - The ID of the project associated with the activities.
	 * @param {object[]} param0.activities - Array of URL activities to sync.
	 * @param {string} param0.token - Access token for authentication with the third-party API.
	 * @param {string} param0.organizationId - The ID of the local organization in Gauzy.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to an array of synchronized integration maps.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	async syncUrlActivities({
		integrationId,
		projectId,
		activities,
		token,
		organizationId
	}): Promise<IIntegrationMap[]> {
		try {
			const tenantId = RequestContext.currentTenantId();
			return await Promise.all(
				await activities.map(async ({ id, site, tracked, user_id, time_slot, task_id }) => {
					const time = moment(time_slot).format('HH:mm:ss');
					const date = moment(time_slot).format('YYYY-MM-DD');

					const employee = await this._getEmployeeByHubstaffUserId(
						user_id,
						token,
						integrationId,
						organizationId
					);
					const { record: task } = await this._integrationMapService.findOneOrFailByOptions({
						where: {
							sourceId: task_id,
							entity: IntegrationEntity.TASK,
							organizationId,
							tenantId
						}
					});
					const entity: IActivity = {
						title: site,
						duration: tracked,
						type: ActivityType.URL,
						time,
						date,
						projectId,
						employeeId: employee ? employee.gauzyId : null,
						taskId: task ? task.gauzyId : null,
						organizationId,
						activityTimestamp: time_slot
					};
					return await this._commandBus.execute(
						new IntegrationMapSyncActivityCommand({
							entity,
							sourceId: id,
							integrationId,
							organizationId
						})
					);
				})
			);
		} catch (error) {
			throw new BadRequestException(error, `Can\'t sync URL ${IntegrationEntity.ACTIVITY}`);
		}
	}

	/**
	 * Auto-sync URL activities for separate projects within a specified date range.
	 *
	 * @param {IIntegrationMap[]} projectsMap - Array of projects to sync URL activities for.
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} token - Access token for authentication with the third-party API.
	 * @param {string} organizationId - The ID of the local organization in Gauzy.
	 * @param {IDateRangeActivityFilter} dateRange - Date range filter for activities.
	 * @returns {Promise<any[]>} - A promise that resolves to an array of mapped URL activities.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	private async _handleUrlActivities(
		projectsMap: IIntegrationMap[],
		integrationId: string,
		token: string,
		organizationId: string,
		dateRange: IDateRangeActivityFilter
	) {
		try {
			const start = moment(dateRange.start).format('YYYY-MM-DD');
			const end = moment(dateRange.end).format('YYYY-MM-DD');
			const pageLimit = 500;

			const urlActivitiesMapped = await Promise.all(
				projectsMap.map(async (project) => {
					const { gauzyId, sourceId } = project;
					const syncedActivities = {
						urlActivities: []
					};

					let stillRecordsAvailable = true;
					let nextPageStartId = null;

					while (stillRecordsAvailable) {
						let url = `projects/${sourceId}/url_activities?page_limit=${pageLimit}&time_slot[start]=${start}&time_slot[stop]=${end}`;
						if (nextPageStartId) {
							url += `&page_start_id=${nextPageStartId}`;
						}

						const { urls, pagination = {} } = await this.fetchIntegration(url, token);

						if (pagination && pagination.hasOwnProperty('next_page_start_id')) {
							const { next_page_start_id } = pagination;
							nextPageStartId = next_page_start_id;
							stillRecordsAvailable = true;
						} else {
							nextPageStartId = null;
							stillRecordsAvailable = false;
						}
						syncedActivities.urlActivities.push(urls);
					}

					const activities = [].concat.apply([], syncedActivities.urlActivities);
					return await this.syncUrlActivities({
						integrationId,
						projectId: gauzyId,
						activities,
						token,
						organizationId
					});
				})
			);
			return urlActivitiesMapped;
		} catch (error) {
			throw new BadRequestException(error, `Can\'t handle URL ${IntegrationEntity.ACTIVITY}`);
		}
	}

	/**
	 * Sync application activities with the local database.
	 *
	 * @param {Object} param0 - Parameters for synchronizing application activities.
	 * @param {string} param0.integrationId - The ID of the integration.
	 * @param {string} param0.projectId - The ID of the project associated with the activities.
	 * @param {any[]} param0.activities - Array of application activities to sync.
	 * @param {string} param0.token - Access token for authentication with the third-party API.
	 * @param {string} param0.organizationId - The ID of the local organization in Gauzy.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to an array of integration mappings.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	async syncAppActivities({
		integrationId,
		projectId,
		activities,
		token,
		organizationId
	}): Promise<IIntegrationMap[]> {
		try {
			const tenantId = RequestContext.currentTenantId();

			// Map application activities and synchronize them
			return await Promise.all(
				await activities.map(async ({ id, name, tracked, user_id, time_slot, task_id }) => {
					const time = moment(time_slot).format('HH:mm:ss');
					const date = moment(time_slot).format('YYYY-MM-DD');

					// Fetch employee from local database or sync if not found
					const employee = await this._getEmployeeByHubstaffUserId(
						user_id,
						token,
						integrationId,
						organizationId
					);

					// Fetch task mapping from local database
					const { record: task } = await this._integrationMapService.findOneOrFailByOptions({
						where: {
							sourceId: task_id,
							entity: IntegrationEntity.TASK,
							organizationId,
							tenantId
						}
					});

					// Prepare activity entity to sync
					const entity: IActivity = {
						title: name,
						duration: tracked,
						type: ActivityType.APP,
						time,
						date,
						projectId,
						employeeId: employee ? employee.gauzyId : null,
						taskId: task ? task.gauzyId : null,
						organizationId,
						activityTimestamp: time_slot
					};

					// Execute command to sync activity with local database
					return await this._commandBus.execute(
						new IntegrationMapSyncActivityCommand({
							entity,
							sourceId: id,
							integrationId,
							organizationId
						})
					);
				})
			);
		} catch (error) {
			throw new BadRequestException(error, `Can\'t sync APP ${IntegrationEntity.ACTIVITY}`);
		}
	}

	/**
	 * Auto sync for application activities for separate projects.
	 *
	 * @param {IIntegrationMap[]} projectsMap - Array of projects to sync application activities for.
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} token - Access token for authentication with the third-party API.
	 * @param {string} organizationId - The ID of the local organization in Gauzy.
	 * @param {IDateRangeActivityFilter} dateRange - Date range filter for activities to sync.
	 * @returns {Promise<any[]>} - A promise that resolves to an array of mapped application activities.
	 * @throws {BadRequestException} - Throws a bad request exception if the sync operation fails.
	 */
	private async _handleAppActivities(
		projectsMap: IIntegrationMap[],
		integrationId: string,
		token: string,
		organizationId: string,
		dateRange: IDateRangeActivityFilter
	): Promise<any[]> {
		try {
			const start = moment(dateRange.start).format('YYYY-MM-DD');
			const end = moment(dateRange.end).format('YYYY-MM-DD');
			const pageLimit = 500;

			// Map application activities for each project and sync
			const appActivitiesMapped = await Promise.all(
				projectsMap.map(async (project) => {
					const { gauzyId, sourceId } = project;
					const syncedActivities = {
						applicationActivities: []
					};

					let stillRecordsAvailable = true;
					let nextPageStartId = null;

					// Fetch application activities in paginated manner
					while (stillRecordsAvailable) {
						let url = `projects/${sourceId}/application_activities?page_limit=${pageLimit}&time_slot[start]=${start}&time_slot[stop]=${end}`;
						if (nextPageStartId) {
							url += `&page_start_id=${nextPageStartId}`;
						}

						const { applications, pagination = {} } = await this.fetchIntegration(url, token);

						// Check for pagination
						if (pagination && pagination.hasOwnProperty('next_page_start_id')) {
							const { next_page_start_id } = pagination;
							nextPageStartId = next_page_start_id;
							stillRecordsAvailable = true;
						} else {
							nextPageStartId = null;
							stillRecordsAvailable = false;
						}

						// Accumulate fetched activities
						syncedActivities.applicationActivities.push(applications);
					}

					// Flatten activities array
					const activities = [].concat.apply([], syncedActivities.applicationActivities);

					// Sync activities with local database
					return await this.syncAppActivities({
						integrationId,
						projectId: gauzyId,
						activities,
						token,
						organizationId
					});
				})
			);

			return appActivitiesMapped;
		} catch (error) {
			console.error(`Error handling APP activities:`, error.message);
			throw new BadRequestException(`Can't handle APP ${IntegrationEntity.ACTIVITY}`, error.message);
		}
	}

	/**
	 * [GARD] The weeks of a date range: Hubstaff refuses activity queries longer than 7 days (HTTP 400).
	 */
	private weeksOf(dateRange: IDateRangeActivityFilter): Array<{ start: moment.Moment; end: moment.Moment }> {
		const weeks: Array<{ start: moment.Moment; end: moment.Moment }> = [];
		const end = moment(dateRange.end);
		let cursor = moment(dateRange.start).startOf('day');
		while (cursor.isBefore(end)) {
			const next = moment.min(cursor.clone().add(7, 'days'), end);
			weeks.push({ start: cursor, end: next });
			cursor = next;
		}
		return weeks;
	}

	/** [GARD] The time slots of the whole Hubstaff organization in one week (every page of them). */
	private async _fetchActivityWeek(
		hubstaffOrganizationId: string,
		week: { start: moment.Moment; end: moment.Moment },
		token: string
	): Promise<IHubstaffTimeSlotActivity[]> {
		const url =
			`organizations/${hubstaffOrganizationId}/activities` +
			`?time_slot[start]=${encodeURIComponent(week.start.toISOString())}` +
			`&time_slot[stop]=${encodeURIComponent(week.end.toISOString())}&page_limit=500`;
		const { activities } = (await this.fetchIntegration(url, token)) || {};
		return (activities || []) as IHubstaffTimeSlotActivity[];
	}

	/**
	 * [GARD] The time slots of the whole Hubstaff organization over a range, week by week: what an update reads first,
	 * to know the projects worked on.
	 */
	private async _fetchActivityWeeks(
		hubstaffOrganizationId: string,
		dateRange: IDateRangeActivityFilter,
		token: string
	): Promise<HubstaffActivityWeek[]> {
		const weeks: HubstaffActivityWeek[] = [];
		for (const week of this.weeksOf(dateRange)) {
			weeks.push({ start: week.start, slots: await this._fetchActivityWeek(hubstaffOrganizationId, week, token) });
		}
		return weeks;
	}

	/**
	 * [GARD] Hubstaff refuses activity queries longer than 7 days (HTTP 400), and {@link _handleActivities} asked for
	 * the whole range per project. The activity of the whole organization is read a week at a time (or taken as read
	 * already, `fetched`), and time logs are built per project, person and task, so the simultaneous work of different
	 * people is not merged.
	 *
	 * @returns One entry per time log synced (the caller counts them).
	 */
	private async _handleWeeklyActivities(
		projectsMap: IIntegrationMap[],
		integrationId: string,
		token: string,
		organizationId: string,
		dateRange: IDateRangeActivityFilter,
		hubstaffOrganizationId: string,
		fetched?: HubstaffActivityWeek[]
	): Promise<boolean[]> {
		const byHubstaffProject = new Map((projectsMap || []).map((project) => [String(project.sourceId), project.gauzyId]));
		let total = 0;
		let failed = 0;
		const weeks: Array<{ start: moment.Moment; end?: moment.Moment; slots?: IHubstaffTimeSlotActivity[] }> =
			fetched ?? this.weeksOf(dateRange);
		for (const week of weeks) {
			// A full sync reads each week as it imports it (one week of slots in memory at a time).
			const activities = week.slots ?? (await this._fetchActivityWeek(hubstaffOrganizationId, week as never, token));
			const groups = new Map<string, { gauzyProjectId: string; slots: IHubstaffTimeSlotActivity[] }>();
			for (const slot of activities) {
				const gauzyProjectId = byHubstaffProject.get(String((slot as any).project_id));
				// A project not imported (archived in Hubstaff) brings no time.
				if (!gauzyProjectId) continue;
				const key = `${gauzyProjectId}|${(slot as any).user_id}|${(slot as any).task_id || ''}`;
				if (!groups.has(key)) groups.set(key, { gauzyProjectId, slots: [] });
				groups.get(key).slots.push(slot);
			}
			for (const { gauzyProjectId, slots } of groups.values()) {
				try {
					slots.sort(
						(a, b) => new Date((a as any).starts_at).getTime() - new Date((b as any).starts_at).getTime()
					);
					const timeLogs = this.formatLogsFromSlots(slots) || [];
					const synced = await this.syncTimeLogs(timeLogs, token, integrationId, organizationId, gauzyProjectId);
					total += synced.length;
				} catch (error) {
					failed++;
					this.logger.warn(`Time log group failed (${week.start.format('YYYY-MM-DD')}): ${error?.message}`);
				}
			}
			this.logger.log(
				`Hubstaff activities week ${week.start.format('YYYY-MM-DD')}: slots=${activities.length} logs total=${total} failed groups=${failed}`
			);
		}
		return new Array(total).fill(true);
	}

	/**
	 * Auto sync activities (time slot) for separate projects.
	 *
	 * @param {IIntegrationMap[]} projectsMap - Array of projects to sync activities for.
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} token - Access token for authentication with the third-party API.
	 * @param {string} organizationId - The ID of the local organization in Gauzy.
	 * @param {IDateRangeActivityFilter} dateRange - Date range filter for activities to sync.
	 * @returns {Promise<IIntegrationMap[]>} - A promise that resolves to an array of integrated time logs.
	 * @throws {HttpException|BadRequestException} - Throws an HTTP exception or bad request exception if the sync operation fails.
	 */
	private async _handleActivities(
		projectsMap: IIntegrationMap[],
		integrationId: string,
		token: string,
		organizationId: string,
		dateRange: IDateRangeActivityFilter
	): Promise<IIntegrationMap[]> {
		try {
			const start = moment(dateRange.start).format('YYYY-MM-DD');
			const end = moment(dateRange.end).format('YYYY-MM-DD');

			const integratedTimeLogs: IIntegrationMap[] = [];

			// Iterate over each project and fetch activities
			for await (const project of projectsMap) {
				const { activities } = await this.fetchIntegration<IHubstaffTimeSlotActivity[]>(
					`projects/${project.sourceId}/activities?time_slot[start]=${start}&time_slot[stop]=${end}`,
					token
				);

				// Skip processing if activities array is empty
				if (isEmpty(activities)) {
					continue;
				}

				// Format fetched activities into time logs
				const timeLogs = this.formatLogsFromSlots(activities);

				// Sync formatted time logs with local database
				const syncedTimeLogs = await this.syncTimeLogs(
					timeLogs,
					token,
					integrationId,
					organizationId,
					project.gauzyId
				);

				// Collect integrated time logs
				integratedTimeLogs.push(...syncedTimeLogs);
			}
			return integratedTimeLogs;
		} catch (error) {
			if (error instanceof HttpException) {
				// Re-throw HTTP exceptions with original response and status
				throw new HttpException(error.getResponse(), error.getStatus());
			}
			// Throw a BadRequestException with detailed error message
			throw new BadRequestException(`Can't handle ${IntegrationEntity.ACTIVITY}`, error.message);
		}
	}

	/**
	 * Auto sync screenshots activities for separate projects.
	 *
	 * @param {IIntegrationMap[]} projectsMap - Array of projects to sync screenshots activities for.
	 * @param {string} integrationId - The ID of the integration.
	 * @param {string} token - Access token for authentication with the third-party API.
	 * @param {string} organizationId - The ID of the local organization in Gauzy.
	 * @param {IDateRangeActivityFilter} dateRange - Date range filter for screenshots activities to sync.
	 * @returns {Promise<IIntegrationMap[][]>} - A promise that resolves to an array of arrays of integrated screenshots activities.
	 * @throws {BadRequestException} - Throws a bad request exception with a detailed error message if the sync operation fails.
	 */
	private async _handleScreenshots(
		projectsMap: IIntegrationMap[],
		integrationId: string,
		token: string,
		organizationId: string,
		dateRange: IDateRangeActivityFilter
	): Promise<IIntegrationMap[][]> {
		try {
			const start = moment(dateRange.start).format('YYYY-MM-DD');
			const end = moment(dateRange.end).format('YYYY-MM-DD');
			const pageLimit = 500;

			return await Promise.all(
				projectsMap.map(async (project) => {
					const { sourceId } = project;
					const syncedActivities = {
						screenshots: []
					};

					let stillRecordsAvailable = true;
					let nextPageStartId = null;

					// Fetch screenshots activities in paginated manner
					while (stillRecordsAvailable) {
						let url = `projects/${sourceId}/screenshots?page_limit=${pageLimit}&time_slot[start]=${start}&time_slot[stop]=${end}`;
						if (nextPageStartId) {
							url += `&page_start_id=${nextPageStartId}`;
						}

						const { screenshots: fetchScreenshots, pagination = {} } = await this.fetchIntegration(
							url,
							token
						);

						if (pagination && pagination.hasOwnProperty('next_page_start_id')) {
							const { next_page_start_id } = pagination;
							nextPageStartId = next_page_start_id;
							stillRecordsAvailable = true;
						} else {
							nextPageStartId = null;
							stillRecordsAvailable = false;
						}

						syncedActivities.screenshots.push(fetchScreenshots);
					}

					// Flatten nested array of screenshots into a single array
					const screenshots = [].concat.apply([], syncedActivities.screenshots);

					// Sync fetched screenshots with local database
					return await this.syncScreenshots({
						integrationId,
						screenshots,
						token,
						organizationId
					});
				})
			);
		} catch (error) {
			// Throw a BadRequestException with detailed error message
			throw new BadRequestException(`Can't handle activities ${IntegrationEntity.SCREENSHOT}`, error.message);
		}
	}

	/**
	 * Automatically synchronize data for integrated entities based on entity settings.
	 *
	 * @param {Object} params - Parameters object containing integration details and synchronization configurations.
	 * @param {string} params.integrationId - The ID of the integration.
	 * @param {string} params.gauzyId - The ID of the local organization in Gauzy.
	 * @param {string} params.sourceId - The ID of the organization/source in the external system.
	 * @param {string} params.token - Access token for authentication with the third-party API.
	 * @param {IDateRangeActivityFilter} params.dateRange - Date range filter for activities to sync.
	 * @returns {Promise<Object[]>} - A promise that resolves to an array of objects containing synchronized data for each entity.
	 * @throws {BadRequestException} - Throws a bad request exception with a detailed error message if any synchronization operation fails.
	 */
	async autoSync({
		integrationId,
		gauzyId,
		sourceId,
		token,
		dateRange,
		mode
	}: {
		integrationId: string;
		gauzyId: string;
		sourceId: string;
		token: string;
		dateRange: IDateRangeActivityFilter;
		/** [GARD] `update`: only what changed since the last sync; `full`: everything (see {@link hubstaffSyncMode}). */
		mode?: 'full' | 'update';
	}): Promise<Object[]> {
		console.log(`${IntegrationEnum.HUBSTAFF} integration start for ${integrationId}`);
		const runStartedAt = new Date();
		/**
		 * GET organization tenant integration entities settings
		 */
		const { entitySettings, lastSyncedAt } = await this._integrationTenantService.findOneByIdString(integrationId, {
			relations: {
				entitySettings: {
					tiedEntities: true
				}
			}
		});

		// [GARD] An update reads the time since the last sync (less a margin for time added late), and the tasks of the
		// projects worked on in it (and of new projects). A connection never synced is synced in full.
		const since = lastSyncedAt ? new Date(lastSyncedAt).getTime() : NaN;
		const update = hubstaffSyncMode(mode) === 'update' && Number.isFinite(since);
		if (update) {
			dateRange = { start: new Date(since - HUBSTAFF_UPDATE_MARGIN_MS), end: runStartedAt } as IDateRangeActivityFilter;
		}
		this.logger.log(
			`${IntegrationEnum.HUBSTAFF} ${update ? 'update' : 'full'} sync of ${sourceId}: ${moment(dateRange?.start).toISOString()} – ${moment(dateRange?.end).toISOString()}`
		);

		//entities have depended entity. eg to fetch Task we need Project id or Org id, because our Task entity is related to Project, the relation here is same, we need project id to fetch Tasks
		const integratedMaps = await Promise.all(
			entitySettings.map(async (setting) => {
				switch (setting.entity) {
					case IntegrationEntity.PROJECT:
						let tasks, activities, screenshots;
						const projectsMap: IIntegrationMap[] = await this._handleProjects(
							sourceId,
							integrationId,
							gauzyId,
							token
						);

						/**
						 * Tasks Sync
						 */
						const taskSetting: IIntegrationEntitySetting = setting.tiedEntities.find(
							(res) => res.entity === IntegrationEntity.TASK
						);
						const activitySetting: IIntegrationEntitySetting = setting.tiedEntities.find(
							(res) => res.entity === IntegrationEntity.ACTIVITY
						);
						// [GARD] An update reads the time first: its projects are the ones whose tasks are read.
						const fetched =
							update && isObject(taskSetting) && taskSetting.sync
								? await this._fetchActivityWeeks(sourceId, dateRange, token)
								: undefined;
						if (isObject(taskSetting) && taskSetting.sync) {
							const projectsOfTasks = fetched
								? projectsWorkedOn(projectsMap, fetched, runStartedAt)
								: projectsMap;
							if (fetched) {
								this.logger.log(
									`Hubstaff update: tasks of ${projectsOfTasks.length} of ${projectsMap.length} projects`
								);
							}
							tasks = await this._handleTasks(projectsOfTasks, integrationId, token, gauzyId);
						}

						/**
						 * Activity Sync
						 */
						if (isObject(activitySetting) && activitySetting.sync) {
							// [GARD] The time of the whole organization, a week at a time; the activity of applications
							// and URLs is not imported.
							activities = await this._handleWeeklyActivities(
								projectsMap,
								integrationId,
								token,
								gauzyId,
								dateRange,
								sourceId,
								fetched
							);
						}

						/**
						 * Activity Screenshot Sync
						 */
						const screenshotSetting: IIntegrationEntitySetting = setting.tiedEntities.find(
							(res) => res.entity === IntegrationEntity.SCREENSHOT
						);
						if (isObject(screenshotSetting) && screenshotSetting.sync) {
							screenshots = await this._handleScreenshots(
								projectsMap,
								integrationId,
								token,
								gauzyId,
								dateRange
							);
						}
						return { tasks, projectsMap, activities, screenshots };
					case IntegrationEntity.CLIENT:
						const clients = await this._handleClients(sourceId, integrationId, gauzyId, token);
						return { clients };
				}
			})
		);
		console.log(`${IntegrationEnum.HUBSTAFF} integration end for ${integrationId}`);

		// The run finished: stamp the connection and announce it (`integration_tenant.synced`) in one transaction. A run
		// that failed above threw before reaching this, so a failure is never announced as a completion. The recording
		// is the run's epilogue, not part of the import — Hubstaff stamped nothing before it existed — so a recording
		// that cannot be made is logged and the run answers what it imported, as it always did.
		try {
			await this._integrationTenantSyncService.recordSyncCompleted(integrationId, {
				organizationId: gauzyId,
				counts: hubstaffSyncCounts(integratedMaps as Array<Record<string, unknown>>)
			});
		} catch (error) {
			this.logger.warn(
				`The finished ${IntegrationEnum.HUBSTAFF} sync of integration ${integrationId} could not be recorded: ${(error as Error)?.message}`
			);
		}

		return integratedMaps;
	}

	/**
	 * Format Hubstaff time slot activities into structured time log entries.
	 *
	 * @param {IHubstaffTimeSlotActivity[]} slots - Array of Hubstaff time slot activities.
	 * @returns {any[]} - Array of structured time log entries.
	 */
	formatLogsFromSlots(slots: IHubstaffTimeSlotActivity[]): any[] {
		if (isEmpty(slots)) {
			return;
		}

		const range = [];
		let i = 0;
		while (slots[i]) {
			const start = moment(slots[i].starts_at);
			const end = moment(slots[i].starts_at).add(slots[i].tracked, 'seconds');

			range.push({
				start: start.toDate(),
				end: end.toDate()
			});
			i++;
		}

		const timeLogs: Array<any> = [];
		const dates: IDateRange[] = mergeOverlappingDateRanges(range);

		if (isNotEmpty(dates)) {
			dates.forEach(({ start, end }) => {
				let i = 0;
				const timeSlots = new Array();

				while (slots[i]) {
					const slotTime = moment(slots[i].starts_at);
					if (slotTime.isBetween(moment(start), moment(end), null, '[]')) {
						timeSlots.push(slots[i]);
					}
					i++;
				}

				const [activity] = this.getLogsActivityFromSlots(timeSlots);
				timeLogs.push({
					startedAt: start,
					stoppedAt: end,
					timeSlots,
					...activity
				});
			});
		}

		return timeLogs;
	}

	/**
	 * Extracts logs activity from time slots.
	 *
	 * @param {IHubstaffTimeSlotActivity[]} timeSlots - Array of Hubstaff time slot activities.
	 * @returns {IHubstaffLogFromTimeSlots[]} - Array of structured log activities.
	 */
	getLogsActivityFromSlots(timeSlots: IHubstaffTimeSlotActivity[]): IHubstaffLogFromTimeSlots[] {
		const timeLogs = timeSlots.reduce((prev, current) => {
			const prevLog = prev[current.date];
			return {
				...prev,
				[current.date]: prevLog
					? {
							id: current.id,
							date: current.date,
							user_id: prevLog.user_id,
							project_id: prevLog.project_id || null,
							task_id: prevLog.task_id || null,
							// this will take the last chunk(slot), maybe we should allow percentage for this, as one time log can have both manual and tracked
							logType: current.client === 'windows' ? TimeLogType.TRACKED : TimeLogType.MANUAL
					  }
					: {
							id: current.id,
							date: current.date,
							user_id: current.user_id,
							project_id: current.project_id || null,
							task_id: current.task_id || null,
							logType: current.client === 'windows' ? TimeLogType.TRACKED : TimeLogType.MANUAL
					  }
			};
		}, {});
		return Object.values(timeLogs);
	}
}
