/**
 * GARD: the task table of the expanded timer window showed "no tasks" over a pager saying "1-10 of 108": the
 * closed tasks were taken out of each page the server sent. The table now pages the tasks that are left.
 */
import { HttpHeaders } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { unionOfTasks } from '../../time-tracker/task-union';
import { FILTERED_SOURCE_SERVER_PAGE, FilteredServerDataSource } from './filtered-server.data-source';

/** A server with `total` tasks, of which every `openEvery`-th is open. */
function server(total: number, openEvery: number) {
	const tasks = Array.from({ length: total }, (_, index) => ({
		id: `task-${index + 1}`,
		status: (index + 1) % openEvery === 0 ? 'open' : 'done'
	}));
	const get = jest.fn((_url: string, { params }: any) => {
		const skip = Number(params.get('skip'));
		const take = Number(params.get('take'));
		return of({
			headers: new HttpHeaders(),
			body: { items: tasks.slice((skip - 1) * take, skip * take), total }
		});
	});
	return { http: { get } as any, get, tasks };
}

function source(http: any, perPage = 10) {
	const dataSource = new FilteredServerDataSource(http, { endPoint: '/api/tasks/pagination' }, undefined, (rows) =>
		rows.filter((row) => row.status === 'open')
	);
	dataSource.setPaging(1, perPage, false);
	return dataSource;
}

describe('FilteredServerDataSource (GARD: pages of the rows that are kept)', () => {
	it('4 open tasks out of 108: the first page shows the 4, and the pager counts 4, not 108', async () => {
		const { http } = server(108, 27);
		const dataSource = source(http);

		const rows = await dataSource.getElements();

		expect(rows.map((row) => row.id)).toEqual(['task-27', 'task-54', 'task-81', 'task-108']);
		expect(dataSource.count()).toBe(4);
	});

	it('reads the server in requests of 50 rows until it has them all', async () => {
		const { http, get } = server(108, 27);

		await source(http).getElements();

		expect(get).toHaveBeenCalledTimes(3);
		expect(get.mock.calls.map(([, { params }]) => [params.get('skip'), params.get('take')])).toEqual([
			['1', String(FILTERED_SOURCE_SERVER_PAGE)],
			['2', String(FILTERED_SOURCE_SERVER_PAGE)],
			['3', String(FILTERED_SOURCE_SERVER_PAGE)]
		]);
	});

	it('every page but the last is full, and no page is empty', async () => {
		const { http } = server(108, 2); // 54 open tasks
		const dataSource = source(http);

		const first = await dataSource.getElements();
		dataSource.setPaging(6, 10, false);
		const last = await dataSource.getElements();

		expect(first).toHaveLength(10);
		expect(first[0].id).toBe('task-2');
		expect(last.map((row) => row.id)).toEqual(['task-102', 'task-104', 'task-106', 'task-108']);
		expect(dataSource.count()).toBe(54);
	});

	it('no tasks on the server: an empty table and a count of 0', async () => {
		const { http, get } = server(0, 1);
		const dataSource = source(http);

		expect(await dataSource.getElements()).toEqual([]);
		expect(dataSource.count()).toBe(0);
		expect(get).toHaveBeenCalledTimes(1);
	});

	it('the operators of the table (the time worked on each task) get the page shown, not every task', async () => {
		const { http } = server(108, 2);
		const dataSource = source(http);
		const seen = jest.fn((rows: any[]) => rows);
		const { map } = await import('rxjs');
		dataSource.registerOperatorFunction(map(seen));

		await dataSource.getElements();

		expect(seen).toHaveBeenCalledTimes(1);
		expect(seen.mock.calls[0][0]).toHaveLength(10);
	});
});

/**
 * GARD 0.2.6: with a team chosen the table shows the tasks assigned to the employee and the tasks of the team. The
 * server has no request for "one or the other": both lists are read and put together.
 */
describe('FilteredServerDataSource (GARD: the rows of several lists)', () => {
	const MINE = [
		{ id: 'INF-16', status: 'open', updatedAt: '2026-12-16T09:00:00Z' },
		{ id: 'BOTH', status: 'open', updatedAt: '2026-12-12T09:00:00Z' },
		{ id: 'MINE-DONE', status: 'done', updatedAt: '2026-12-11T09:00:00Z' }
	];
	const OF_TEAM = [
		{ id: 'SPR-5', status: 'open', updatedAt: '2026-12-15T09:00:00Z' },
		{ id: 'BOTH', status: 'open', updatedAt: '2026-12-12T09:00:00Z' },
		{ id: 'TEAM-DONE', status: 'done', updatedAt: '2026-12-10T09:00:00Z' }
	];

	function listsServer(failTeam = false) {
		const get = jest.fn((_url: string, { params }: any) => {
			const ofTeam = params.has('where[teams][0]');
			if (ofTeam && failTeam) {
				return throwError(() => new Error('403'));
			}
			const rows = ofTeam ? OF_TEAM : MINE;
			return of({ headers: new HttpHeaders(), body: { items: rows, total: rows.length } });
		});
		return { http: { get } as any, get };
	}

	function unionSource(http: any, alsoWhere: Record<string, unknown>[]) {
		const dataSource = new FilteredServerDataSource(
			http,
			{ endPoint: '/api/tasks/pagination', where: { organizationId: 'org-1', members: { id: 'me' } } },
			undefined,
			(rows) => rows.filter((row) => row.status === 'open'),
			alsoWhere,
			unionOfTasks
		);
		dataSource.setPaging(1, 10, false);
		return dataSource;
	}

	it('the employee\'s task without a team and the tasks of the team, each once, without the closed ones', async () => {
		const { http, get } = listsServer();
		const dataSource = unionSource(http, [{ organizationId: 'org-1', teams: ['team-1'] }]);

		const rows = await dataSource.getElements();

		expect(rows.map((row) => row.id)).toEqual(['INF-16', 'SPR-5', 'BOTH']);
		expect(dataSource.count()).toBe(3);
		const asked = get.mock.calls.map(([, { params }]) => ({
			member: params.get('where[members][id]'),
			team: params.get('where[teams][0]')
		}));
		expect(asked).toEqual([
			{ member: 'me', team: null },
			{ member: null, team: 'team-1' }
		]);
	});

	it('without a team there is one list, asked as before', async () => {
		const { http, get } = listsServer();
		const dataSource = unionSource(http, []);

		const rows = await dataSource.getElements();

		expect(rows.map((row) => row.id)).toEqual(['INF-16', 'BOTH']);
		expect(get).toHaveBeenCalledTimes(1);
	});

	it('the tasks of the team cannot be read: the table shows the employee\'s own', async () => {
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { http } = listsServer(true);
		const dataSource = unionSource(http, [{ organizationId: 'org-1', teams: ['team-1'] }]);

		const rows = await dataSource.getElements();

		expect(rows.map((row) => row.id)).toEqual(['INF-16', 'BOTH']);
		jest.restoreAllMocks();
	});

	it('the table\'s own filter is the one of the table again after the lists were read', async () => {
		const { http } = listsServer();
		const dataSource = unionSource(http, [{ organizationId: 'org-1', teams: ['team-1'] }]);

		await dataSource.getElements();

		expect((dataSource as any).conf.where).toEqual({ organizationId: 'org-1', members: { id: 'me' } });
	});
});
