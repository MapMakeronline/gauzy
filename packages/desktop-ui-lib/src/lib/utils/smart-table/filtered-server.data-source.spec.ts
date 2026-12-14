/**
 * GARD: the task table of the expanded timer window showed "no tasks" over a pager saying "1-10 of 108": the
 * closed tasks were taken out of each page the server sent. The table now pages the tasks that are left.
 */
import { HttpHeaders } from '@angular/common/http';
import { of } from 'rxjs';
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
