import { HttpClient, HttpHeaders } from '@angular/common/http';
import { firstValueFrom, from, Observable } from 'rxjs';
import { AbstractCacheService } from '../../services/abstract-cache.service';
import { CachedServerDataSource } from './cached-server.data-source';
import { ServerSourceConf } from './server-source.conf';

/** How many rows one request to the server asks for. */
export const FILTERED_SOURCE_SERVER_PAGE = 50;
/** How many requests one load makes at most (2000 rows looked through). */
export const FILTERED_SOURCE_MAX_REQUESTS = 40;

/**
 * GARD: a server data source for a table that leaves rows out with a filter the server cannot apply (the timer's
 * "no done or cancelled tasks").
 *
 * `CachedServerDataSource` asks the server for the page the table is on, and a filter applied to that page leaves
 * pages with fewer rows, or none, while the pager still counts the rows of the server ("1-10 of 108" over an
 * empty table). This source reads all the rows the server has for the table's filters, applies the filter, and
 * pages what is left: `count()` is the number of rows kept, and every page but the last is full.
 *
 * The rows are read in requests of `FILTERED_SOURCE_SERVER_PAGE`, at most `FILTERED_SOURCE_MAX_REQUESTS` of them,
 * through the same cache as before, so moving between the pages of the table asks the server nothing new.
 */
export class FilteredServerDataSource extends CachedServerDataSource {
	/**
	 * @param keep Returns the rows that stay, in the same order.
	 */
	constructor(
		http: HttpClient,
		conf: ServerSourceConf | {},
		cacheService: AbstractCacheService<any> | undefined,
		private readonly keep: (rows: any[]) => any[]
	) {
		super(http, conf, cacheService);
	}

	/** Answers like the server does, with the page of the kept rows and their number. */
	protected override requestElements(): Observable<any> {
		this._loading$.next(true);
		return from(this.pageOfKeptRows());
	}

	private async pageOfKeptRows(): Promise<{ headers: HttpHeaders; body: Record<string, unknown> }> {
		const kept = this.keep(await this.allRows());
		const page = Number(this.pagingConf?.['page']) || 1;
		const perPage = Number(this.pagingConf?.['perPage']) || 0;
		const rows = perPage > 0 ? kept.slice((page - 1) * perPage, page * perPage) : kept;
		return {
			headers: new HttpHeaders(),
			body: { [this.conf.dataKey]: rows, [this.conf.totalKey]: kept.length }
		};
	}

	/** Every row the server has for the filters of the table. */
	private async allRows(): Promise<any[]> {
		const rows: any[] = [];
		for (let page = 1; page <= FILTERED_SOURCE_MAX_REQUESTS; page++) {
			const params = this.createRequestParams({
				[this.conf.pagerPageKey]: page,
				[this.conf.pagerLimitKey]: FILTERED_SOURCE_SERVER_PAGE
			});
			const response = await firstValueFrom(
				this.cacheService
					? this.cachedRequestElements(params)
					: this.http.get(this.conf.endPoint, { params, observe: 'response' })
			);
			// (the rows as the server sent them: `resultMap` is applied once, to the page handed to the table)
			const body = response?.body;
			const items = this.conf.dataKey ? body?.[this.conf.dataKey] : body;
			if (!Array.isArray(items) || !items.length) {
				break;
			}
			rows.push(...items);
			if (rows.length >= this.extractTotalFromResponse(response)) {
				break;
			}
		}
		return rows;
	}
}
