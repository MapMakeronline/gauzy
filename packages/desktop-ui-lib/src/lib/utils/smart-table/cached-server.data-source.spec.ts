import { HttpHeaders } from '@angular/common/http';
import { of, throwError } from 'rxjs';
import { CachedServerDataSource } from './cached-server.data-source';

describe('CachedServerDataSource', () => {
	const conf = { endPoint: '/api/tasks/pagination', sortRelations: { taskStatus: 'order' } };
	const answer = () => of({ headers: new HttpHeaders(), body: { items: [], total: 0 } });

	/** The `order…` parameters of the request sent with this sorting. */
	async function orderSentFor(sort: { field: string; direction: string | null }[]): Promise<Record<string, string>> {
		const get = jest.fn((_url: string, _options: any) => answer());
		const source = new CachedServerDataSource({ get } as any, conf);
		source.setSort(sort as any, false);
		await source.getElements();
		const params = get.mock.calls[0][1].params;
		return Object.fromEntries(
			params
				.keys()
				.filter((key: string) => key.startsWith('order'))
				.map((key: string) => [key, params.get(key)])
		);
	}

	it('sorts a relation by the field named for it, and a plain column by itself', async () => {
		expect(
			await orderSentFor([
				{ field: 'taskStatus', direction: 'desc' },
				{ field: 'title', direction: 'asc' }
			])
		).toEqual({ 'order[taskStatus][order]': 'DESC', 'order[title]': 'ASC' });
	});

	it('leaves out a column whose sorting was switched off', async () => {
		expect(await orderSentFor([{ field: 'title', direction: null }])).toEqual({});
	});

	it('switches a one-way column off with the second click, and turns the others around', () => {
		const source = new CachedServerDataSource({} as any, { ...conf, sortOneWay: ['taskStatus'] });
		source.updateSort([{ field: 'title', direction: 'desc' }], false);
		source.updateSort([{ field: 'taskStatus', direction: 'asc' }], false);
		expect(source.getSort().map(({ direction }) => direction)).toEqual(['asc', 'desc']);
		source.updateSort([{ field: 'taskStatus', direction: 'desc' }], false);
		expect(source.getSort().map(({ direction }) => direction)).toEqual([null, 'desc']);
	});

	it("fails with the server's message, not [object Object]", async () => {
		const get = () => throwError(() => ({ message: 'Http failure', error: { message: 'Wrong query' } }));
		const source = new CachedServerDataSource({ get } as any, conf);
		await expect(source.getElements()).rejects.toThrow('Wrong query');
	});
});
