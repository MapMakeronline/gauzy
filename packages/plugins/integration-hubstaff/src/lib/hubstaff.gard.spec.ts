import { of } from 'rxjs';
import { HttpException } from '@nestjs/common';
import {
	HUBSTAFF_UPDATE_MARGIN_MS,
	HubstaffService,
	hubstaffSyncMode,
	projectsWorkedOn,
	retryAfterMs,
	spacingFromRateLimit
} from './hubstaff.service';

/**
 * [GARD] The pace of the Hubstaff requests follows what Hubstaff tells of its rate limit: the requests left in the
 * window are spread over the time until it resets (never closer than the floor, 1 s), and a 429 waits as long as its
 * Retry-After asks.
 */
describe('Hubstaff rate limit (GARD)', () => {
	const now = Date.parse('2026-12-08T12:00:00Z');
	afterEach(() => {
		delete process.env['HUBSTAFF_FLOOR_SPACING_MS'];
	});

	it('tells no pace without both headers', () => {
		expect(spacingFromRateLimit(undefined, now)).toBeNull();
		expect(spacingFromRateLimit({}, now)).toBeNull();
		expect(spacingFromRateLimit({ 'x-rate-limit-remaining': '100' }, now)).toBeNull();
		expect(spacingFromRateLimit({ 'x-rate-limit-reset': '60' }, now)).toBeNull();
		expect(spacingFromRateLimit({ 'x-rate-limit-remaining': 'many', 'x-rate-limit-reset': '60' }, now)).toBeNull();
	});

	it('spreads the requests left over the time until the reset, keeping a few', () => {
		// 3600 s for 905 requests, 5 kept: 4 s apart
		expect(spacingFromRateLimit({ 'x-rate-limit-remaining': '905', 'x-rate-limit-reset': '3600' }, now)).toBe(4000);
		// the reset as a moment (epoch seconds): 600 s away for 305 requests: 2 s apart
		const reset = String(now / 1000 + 600);
		expect(spacingFromRateLimit({ 'X-Rate-Limit-Remaining': '305', 'X-Rate-Limit-Reset': reset }, now)).toBe(2000);
	});

	it('goes no faster than the floor, and no slower than a minute', () => {
		expect(spacingFromRateLimit({ 'x-rate-limit-remaining': '10000', 'x-rate-limit-reset': '60' }, now)).toBe(1000);
		process.env['HUBSTAFF_FLOOR_SPACING_MS'] = '250';
		expect(spacingFromRateLimit({ 'x-rate-limit-remaining': '10000', 'x-rate-limit-reset': '60' }, now)).toBe(250);
		expect(spacingFromRateLimit({ 'x-rate-limit-remaining': '0', 'x-rate-limit-reset': '3600' }, now)).toBe(60_000);
	});

	it('reads Retry-After as seconds or as a date', () => {
		expect(retryAfterMs('120', now)).toBe(120_000);
		expect(retryAfterMs(new Date(now + 30_000).toUTCString(), now)).toBe(30_000);
		expect(retryAfterMs(null, now)).toBeNull();
		expect(retryAfterMs('soon', now)).toBeNull();
	});
});

/** [GARD] An update syncs only what changed since the last sync; a full sync everything. */
describe('Hubstaff update instead of a full sync (GARD)', () => {
	afterEach(() => {
		delete process.env['HUBSTAFF_SYNC_MODE'];
	});

	it('takes the mode asked for, else HUBSTAFF_SYNC_MODE, else full', () => {
		expect(hubstaffSyncMode()).toBe('full');
		process.env['HUBSTAFF_SYNC_MODE'] = 'update';
		expect(hubstaffSyncMode()).toBe('update');
		expect(hubstaffSyncMode('full')).toBe('full');
		expect(hubstaffSyncMode('nonsense')).toBe('full');
	});

	it('reads the tasks of the projects worked on, and of the projects just created', () => {
		const runStartedAt = new Date('2026-12-08T12:00:00Z');
		const projects = [
			{ sourceId: 1, createdAt: '2026-11-20T10:00:00Z' },
			{ sourceId: 2, createdAt: '2026-11-20T10:00:00Z' },
			{ sourceId: 3, createdAt: '2026-12-08T12:00:05Z' }
		];
		const weeks = [{ slots: [{ project_id: 2 }, { project_id: 2 }, { project_id: 99 }] }];
		expect(projectsWorkedOn(projects, weeks, runStartedAt).map((project) => project.sourceId)).toEqual([2, 3]);
	});

	const service = (connection: Record<string, unknown>) =>
		new HubstaffService(
			{} as never,
			{} as never,
			{ findOneByIdString: jest.fn(async () => connection) } as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{ recordSyncCompleted: jest.fn(async () => undefined) } as never
		);
	const projectSettings = [
		{
			entity: 'Project',
			tiedEntities: [
				{ entity: 'Task', sync: true },
				{ entity: 'Activity', sync: true }
			]
		}
	];
	const run = {
		integrationId: 'integration-1',
		gauzyId: 'org-1',
		sourceId: 'hs-org',
		token: 'token',
		dateRange: { start: new Date('2020-01-01'), end: new Date('2026-12-08') } as never
	};

	it('an update reads the time since the last sync (less the margin) first, and the tasks of its projects only', async () => {
		const lastSyncedAt = new Date('2026-11-20T21:05:18Z');
		const subject = service({ entitySettings: projectSettings, lastSyncedAt });
		const projectsMap = [
			{ sourceId: 1, gauzyId: 'p1', createdAt: '2026-11-20T10:00:00Z' },
			{ sourceId: 2, gauzyId: 'p2', createdAt: '2026-11-20T10:00:00Z' }
		];
		const weeks = [{ start: null, slots: [{ project_id: 2 }] }];
		jest.spyOn(subject as any, '_handleProjects').mockResolvedValue(projectsMap);
		const fetchWeeks = jest.spyOn(subject as any, '_fetchActivityWeeks').mockResolvedValue(weeks);
		const handleTasks = jest.spyOn(subject as any, '_handleTasks').mockResolvedValue([]);
		const handleActivities = jest.spyOn(subject as any, '_handleWeeklyActivities').mockResolvedValue([]);

		await subject.autoSync({ ...run, mode: 'update' });

		const range = fetchWeeks.mock.calls[0][1] as { start: Date; end: Date };
		expect(range.start.getTime()).toBe(lastSyncedAt.getTime() - HUBSTAFF_UPDATE_MARGIN_MS);
		expect(handleTasks.mock.calls[0][0]).toEqual([projectsMap[1]]);
		// the time read already is imported as read
		expect(handleActivities.mock.calls[0][6]).toBe(weeks);
	});

	it('a connection never synced, or a full sync, reads every project over the range asked for', async () => {
		for (const [connection, mode] of [
			[{ entitySettings: projectSettings, lastSyncedAt: null }, 'update'],
			[{ entitySettings: projectSettings, lastSyncedAt: new Date('2026-11-20') }, 'full']
		] as const) {
			const subject = service(connection);
			const projectsMap = [{ sourceId: 1, gauzyId: 'p1' }];
			jest.spyOn(subject as any, '_handleProjects').mockResolvedValue(projectsMap);
			const fetchWeeks = jest.spyOn(subject as any, '_fetchActivityWeeks');
			const handleTasks = jest.spyOn(subject as any, '_handleTasks').mockResolvedValue([]);
			const handleActivities = jest.spyOn(subject as any, '_handleWeeklyActivities').mockResolvedValue([]);

			await subject.autoSync({ ...run, mode });

			expect(fetchWeeks).not.toHaveBeenCalled();
			expect(handleTasks.mock.calls[0][0]).toBe(projectsMap);
			expect(handleActivities.mock.calls[0][4]).toBe(run.dateRange);
		}
	});
});

/**
 * [GARD] A session imported before that has grown since came back under a new source id (its last slot) and was
 * imported a second time over the first: the log imported before is extended instead.
 */
describe('HubstaffService — an imported session that grows extends its time log (GARD)', () => {
	const input = {
		sourceId: 1002,
		employeeId: 'e1',
		projectId: 'p1',
		taskId: 't1',
		startedAt: new Date('2026-12-08T08:00:00Z'),
		stoppedAt: new Date('2026-12-08T11:00:00Z'),
		integrationId: 'integration-1',
		organizationId: 'org-1',
		tenantId: 'tenant-1'
	};
	const setup = ({ mapped = null, existing = null }: { mapped?: unknown; existing?: unknown }) => {
		const where: string[] = [];
		const builder: any = {
			where: jest.fn((clause: string) => (where.push(clause), builder)),
			andWhere: jest.fn((clause: string) => (where.push(clause), builder)),
			orderBy: jest.fn(() => builder),
			getOne: jest.fn(async () => existing)
		};
		const repository = { createQueryBuilder: jest.fn(() => builder), update: jest.fn(async () => undefined) };
		const execute = jest.fn(async (command: any) => ({ id: 'map-new', ...command.input }));
		const subject = new HubstaffService(
			{} as never,
			{ execute } as never,
			{} as never,
			{} as never,
			{
				findOneByWhereOptions: jest.fn(async () => {
					if (mapped) return mapped;
					throw new Error('not found');
				})
			} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{ typeOrmTimeLogRepository: repository } as never
		);
		return { subject, repository, execute, where };
	};

	it('extends an overlapping Hubstaff log of the same person, project and task, and maps the new id to it', async () => {
		const existing = { id: 'log-1', taskId: 't1', startedAt: new Date('2026-12-08T08:00:00Z'), stoppedAt: new Date('2026-12-08T10:00:00Z') };
		const { subject, repository, execute, where } = setup({ existing });

		const map = await (subject as any).extendImportedTimeLog(input);

		expect(where).toEqual(expect.arrayContaining(['log.employeeId = :employeeId', 'log.projectId = :projectId']));
		// the task is not compared: a session imported before may now be named under another task
		expect(where.some((clause) => clause.includes('taskId'))).toBe(false);
		expect(repository.update).toHaveBeenCalledWith(
			{ id: 'log-1', tenantId: 'tenant-1' },
			{ startedAt: new Date('2026-12-08T08:00:00Z'), stoppedAt: new Date('2026-12-08T11:00:00Z') }
		);
		expect(execute.mock.calls[0][0].input).toMatchObject({ entity: 'TimeLog', gauzyId: 'log-1', sourceId: 1002 });
		expect(map).toMatchObject({ gauzyId: 'log-1' });
	});

	it('changes nothing for a source id mapped already, or when no log overlaps (the log is created as before)', async () => {
		const mapped = setup({ mapped: { id: 'map-1' } });
		expect(await (mapped.subject as any).extendImportedTimeLog(input)).toBeNull();
		expect(mapped.repository.createQueryBuilder).not.toHaveBeenCalled();

		const alone = setup({});
		expect(await (alone.subject as any).extendImportedTimeLog({ ...input, taskId: null })).toBeNull();
		expect(alone.repository.update).not.toHaveBeenCalled();
		expect(alone.execute).not.toHaveBeenCalled();
	});

	it('takes the task Hubstaff names now for the same session imported under another task, or under none', async () => {
		const same = { id: 'log-1', taskId: 'old-task', startedAt: input.startedAt, stoppedAt: input.stoppedAt };
		const renamed = setup({ existing: same });
		await (renamed.subject as any).extendImportedTimeLog(input);
		expect(renamed.repository.update).toHaveBeenCalledWith({ id: 'log-1', tenantId: 'tenant-1' }, { taskId: 't1' });

		const untasked = { id: 'log-2', taskId: null, startedAt: new Date('2026-12-08T09:00:00Z'), stoppedAt: input.stoppedAt };
		const filled = setup({ existing: untasked });
		await (filled.subject as any).extendImportedTimeLog(input);
		expect(filled.repository.update).toHaveBeenCalledWith(
			{ id: 'log-2', tenantId: 'tenant-1' },
			{ startedAt: input.startedAt, stoppedAt: input.stoppedAt, taskId: 't1' }
		);
	});

	it('keeps the task of a log the new session overlaps only in part', async () => {
		const longer = { id: 'log-3', taskId: 'other-task', startedAt: new Date('2026-12-08T07:00:00Z'), stoppedAt: new Date('2026-12-08T09:00:00Z') };
		const { subject, repository } = setup({ existing: longer });
		await (subject as any).extendImportedTimeLog(input);
		expect(repository.update).toHaveBeenCalledWith(
			{ id: 'log-3', tenantId: 'tenant-1' },
			{ startedAt: new Date('2026-12-08T07:00:00Z'), stoppedAt: new Date('2026-12-08T11:00:00Z') }
		);
	});

	it('maps without an update when the log covers the session already', async () => {
		const existing = { id: 'log-1', taskId: 't1', startedAt: new Date('2026-12-08T07:00:00Z'), stoppedAt: new Date('2026-12-08T12:00:00Z') };
		const { subject, repository, execute } = setup({ existing });

		await (subject as any).extendImportedTimeLog(input);

		expect(repository.update).not.toHaveBeenCalled();
		expect(execute).toHaveBeenCalledTimes(1);
	});
});

/**
 * [GARD] An expired Hubstaff token answered the webapp a 500, so its interceptor (which refreshes on a 401) never
 * refreshed it: the integration stayed broken from the day the token expired.
 */
describe('Hubstaff token expiry reaches the webapp as a 401 (GARD)', () => {
	const service = (fetchIntegration: jest.Mock) => {
		const subject = new HubstaffService(
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never
		);
		jest.spyOn(subject, 'fetchIntegration').mockImplementation(fetchIntegration);
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		return subject;
	};

	it('answers a 401 when Hubstaff refuses the token, for organizations and for projects', async () => {
		const refused = jest.fn(async () => {
			throw new HttpException({ message: 'Request failed with status code 401' }, 401);
		});
		const subject = service(refused);
		await expect(subject.fetchOrganizations('expired')).rejects.toMatchObject({ status: 401 });
		await expect(subject.fetchOrganizationProjects({ organizationId: 'o', token: 'expired' })).rejects.toMatchObject({
			status: 401
		});
	});

	it('keeps any other failure a plain error', async () => {
		const failing = jest.fn(async () => {
			throw new HttpException({ message: 'Bad Gateway' }, 502);
		});
		const error = await service(failing)
			.fetchOrganizations('token')
			.catch((e) => e);
		expect(error).not.toBeInstanceOf(HttpException);
		expect(error.message).toBe('Unable to fetch organizations from Hubstaff');
	});
});

/**
 * [GARD] The refreshed tokens were saved with `create(<array of settings>)`, which inserted one row without a name and
 * failed: Hubstaff had rotated the tokens, and the new ones were lost.
 */
describe('HubstaffService.refreshToken saves the rotated tokens (GARD)', () => {
	const stored = () => [
		{ id: 's1', settingsName: 'access_token', settingsValue: 'old-access' },
		{ id: 's2', settingsName: 'refresh_token', settingsValue: 'old-refresh' },
		{ id: 's3', settingsName: 'client_id', settingsValue: 'cid' },
		{ id: 's4', settingsName: 'client_secret', settingsValue: 'csecret' }
	];
	const setup = (answer: Record<string, unknown>) => {
		const update = jest.fn(async () => undefined);
		const create = jest.fn(async () => undefined);
		const http = { post: jest.fn(() => of({ data: answer })) };
		const subject = new HubstaffService(
			http as never,
			{} as never,
			{} as never,
			{ find: jest.fn(async () => stored()), update, create } as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never
		);
		return { subject, update, create };
	};

	it('writes the new access and refresh tokens to their own rows, and inserts nothing', async () => {
		const { subject, update, create } = setup({ access_token: 'new-access', refresh_token: 'new-refresh', expires_in: 3600 });

		const answer = await subject.refreshToken('integration-1' as never);

		expect(create).not.toHaveBeenCalled();
		expect(update).toHaveBeenCalledWith('s1', { settingsValue: 'new-access' });
		expect(update).toHaveBeenCalledWith('s2', { settingsValue: 'new-refresh' });
		expect(update).toHaveBeenCalledTimes(2);
		expect(answer).toEqual({ access_token: 'new-access', token_type: undefined, expires_in: 3600, scope: undefined });
	});

	it('keeps the stored refresh token when Hubstaff sends none', async () => {
		const { subject, update } = setup({ access_token: 'new-access' });

		await subject.refreshToken('integration-1' as never);

		expect(update).toHaveBeenCalledTimes(1);
		expect(update).toHaveBeenCalledWith('s1', { settingsValue: 'new-access' });
	});
});

/**
 * [GARD] The organization map was looked up within the organization selected in the webapp: a sync started from
 * another one created a second Gauzy organization and imported into it, and a mapped organization got Hubstaff's name
 * and the API's default currency (USD) over its own.
 */
describe('HubstaffService.syncOrganizations keeps the first map and the organization as it is (GARD)', () => {
	const setup = (maps: unknown[]) => {
		const find = jest.fn(async () => maps);
		const execute = jest.fn(async () => ({ id: 'created-map' }));
		const subject = new HubstaffService(
			{} as never,
			{ execute } as never,
			{} as never,
			{} as never,
			{ find } as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never
		);
		const fetch = jest.spyOn(subject, 'fetchIntegration').mockResolvedValue({ organization: { name: 'GARD', status: 'active' } });
		return { subject, find, execute, fetch };
	};
	const input = { integrationId: 'integration-1', organizationId: 'selected-org', organizations: [{ sourceId: '75451' }], token: 't' };

	it('answers the oldest map of the Hubstaff organization, whatever organization is selected, and changes nothing', async () => {
		const first = { id: 'map-first', gauzyId: 'gard-main', sourceId: '75451' };
		const { subject, find, execute, fetch } = setup([first]);

		expect(await subject.syncOrganizations(input)).toEqual([first]);

		const query = (find.mock.calls[0] as any[])[0];
		expect(query.where).toEqual(expect.objectContaining({ entity: 'Organization', sourceId: '75451', integrationId: 'integration-1' }));
		expect(query.where.organizationId).toBeUndefined();
		expect(query.order).toEqual({ createdAt: 'ASC' });
		expect(execute).not.toHaveBeenCalled();
		expect(fetch).not.toHaveBeenCalled();
	});

	it('creates the organization and its map only for a Hubstaff organization never synced', async () => {
		const { subject, execute, fetch } = setup([]);

		expect(await subject.syncOrganizations(input)).toEqual([{ id: 'created-map' }]);
		expect(fetch).toHaveBeenCalledWith('organizations/75451', 't');
		expect(execute).toHaveBeenCalledTimes(1);
	});
});

/**
 * [GARD] GARD's contacts were entered in Gauzy before the Hubstaff clients were ever synced: a client with no map was
 * created a second time. It is now matched to the contact of its name.
 */
describe('HubstaffService.syncClients matches a client to the contact of its name (GARD)', () => {
	const setup = (contacts: Array<{ id: string; name: string }>) => {
		const execute = jest.fn(async (command: any) =>
			command.input?.entity === 'Client' ? { id: 'map-' + command.input.sourceId, ...command.input } : { id: 'new-contact' }
		);
		const subject = new HubstaffService(
			{} as never,
			{ execute } as never,
			{} as never,
			{} as never,
			{ findOneOrFailByOptions: jest.fn(async () => ({ success: false, record: null })) } as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			{} as never,
			undefined,
			{ find: jest.fn(async () => contacts) } as never
		);
		return { subject, execute };
	};
	const client = (id: string, name: string) => ({ id, name, emails: [], phone: null as never });

	it('maps a client to the existing contact of its name, case and spacing aside, and creates none', async () => {
		const { subject, execute } = setup([{ id: 'contact-1', name: 'Gmina  Pilchowice' }]);

		const maps = await subject.syncClients({
			integrationId: 'integration-1',
			organizationId: 'org-1',
			clients: [client('h1', 'gmina pilchowice ')]
		});

		expect(execute).toHaveBeenCalledTimes(1);
		expect(execute.mock.calls[0][0].input).toMatchObject({ entity: 'Client', gauzyId: 'contact-1', sourceId: 'h1' });
		expect(maps[0]).toMatchObject({ gauzyId: 'contact-1' });
	});

	it('creates a client with no contact of its name once, even when it is listed twice', async () => {
		const { subject, execute } = setup([]);

		await subject.syncClients({
			integrationId: 'integration-1',
			organizationId: 'org-1',
			clients: [client('h1', 'Nowy Klient'), client('h2', 'Nowy  klient')]
		});

		const created = execute.mock.calls.filter(([command]: any[]) => command.input?.entity !== 'Client');
		expect(created).toHaveLength(1);
		const mapped = execute.mock.calls.filter(([command]: any[]) => command.input?.entity === 'Client');
		expect(mapped.map(([command]: any[]) => command.input.gauzyId)).toEqual(['new-contact', 'new-contact']);
	});
});
