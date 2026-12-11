import { Injectable } from '@angular/core';
import { concatMap, filter, Observable } from 'rxjs';
import { ListRequestGuard } from './list-request-guard';
import { SelectorQuery } from './selector.query';
import { isWholeEntry, SelectorStore } from './selector.store';

@Injectable({
	providedIn: 'root'
})
export abstract class SelectorService<T> {
	/**
	 * The loads under way: `load()` puts an answer in the list only while it still belongs to it (no `resetPage()` and
	 * the same organization since the request).
	 */
	protected readonly requests = new ListRequestGuard();

	/**
	 * The search the list shows the results of, `null` without one. Every page of the list is asked with it, until
	 * `resetPage()` starts the list over.
	 */
	protected term: string | null = null;

	/**
	 * Filters a window puts over the ones read from the other selectors' stores, `null` without any. The change
	 * dialog of a running timer lists what ITS form has chosen (the tasks of the project picked there), while the
	 * stores keep what the timer runs with. Every load uses them, whoever asks (a search, the next page), until the
	 * window takes them back.
	 */
	protected scope: Record<string, unknown> | null = null;

	/** True while the page is changed by the service itself: no load follows from `onScroll$`. */
	private _quiet = false;

	/** The lookup of a selection made by an id that no loaded page has (see the `selected` setter). */
	private _lookup: Promise<void> = Promise.resolve();

	protected constructor(
		public readonly selectorStore: SelectorStore<T>,
		public readonly selectorQuery: SelectorQuery<T>
	) {}

	public abstract load(options?: { searchTerm?: string }): Promise<void>;

	/** Whether the lists cannot be asked for now. */
	protected isOffline(): boolean {
		return false;
	}

	/**
	 * Reads one entry of the list from the server, the way the list itself is read (so only an entry the employee
	 * may pick comes back). `undefined`: this selector has no such request. `null`: the server does not offer it.
	 * A rejection (offline, a failed request) says nothing either way.
	 */
	protected fetchById(_id: string): Promise<T | null> | undefined {
		return undefined;
	}

	public getAll$(): Observable<T[]> {
		return this.selectorQuery.data$;
	}

	public getAll(): T[] {
		return this.selectorQuery.data;
	}

	public get selected(): T {
		return this.selectorQuery.selected;
	}

	/**
	 * Selects an entry, or the entry with an id.
	 *
	 * The list holds only the pages loaded so far (10 entries each). An id found on none of them used to EMPTY the
	 * selection (the "Project" field went blank although a project was chosen, and the next start or restart was
	 * sent without it). Now the entry selected stays when it has that id; otherwise the id is kept and the entry is
	 * read from the server. Only an entry the server does not offer is dropped.
	 */
	public set selected(selected: T | string) {
		if (typeof selected !== 'string' || !selected) {
			this.selectorStore.updateSelected(selected);
			return;
		}
		const id = selected;
		const known = this.find(id);
		if (isWholeEntry(known)) {
			this.selectorStore.update({ selected: known });
			return;
		}
		const lookup = this.fetchById(id);
		if (!lookup) {
			this.selectorStore.update({ selected: known ?? null }); // this selector cannot read a single entry
			return;
		}
		this.selectorStore.update({ selected: { id } as unknown as T });
		this._lookup = lookup
			.then((entry) => {
				if ((this.selectorQuery.selected as any)?.id !== id) {
					return; // another choice was made meanwhile
				}
				this.selectorStore.update({ selected: entry ?? null });
			})
			.catch((error) => {
				// Unknown whether the entry exists (network): the id stays, a later list page may bring the entry.
				console.warn('[Selector] The selected entry could not be read', error);
			});
	}

	/**
	 * Reads the entry of a selection still known only by its id (its lookup failed, or it was kept that way from the
	 * last run), so the field can show its name.
	 */
	public completeSelected(): void {
		const selected: any = this.selectorQuery.selected;
		if (selected?.id && !isWholeEntry(selected)) {
			this.selected = selected.id;
		}
	}

	/** Settles once a selection made by id has been looked up on the server (at once when none is under way). */
	public whenSelectedKnown(): Promise<void> {
		return this._lookup;
	}

	/** The entry with this id among the pages loaded, or the selected one. */
	public find(id: string): T | undefined {
		if (!id) {
			return undefined;
		}
		const entry = this.selectorQuery.data?.find((value: any) => value?.id === id);
		if (entry) {
			return entry;
		}
		const selected: any = this.selectorQuery.selected;
		return selected?.id === id ? selected : undefined;
	}

	public set hasPermission(hasPermission: boolean) {
		this.selectorStore.update({ hasPermission: hasPermission });
	}

	public get hasPermission(): boolean {
		return this.selectorStore.getValue().hasPermission;
	}

	public get hasPermission$(): Observable<boolean> {
		return this.selectorQuery.hasPermission$;
	}

	public get selected$(): Observable<T> {
		return this.selectorQuery.selected$;
	}

	/** The search the list shows the results of, `null` without one. */
	public get searchTerm(): string | null {
		return this.term;
	}

	public onScrollToEnd(): void {
		if (this.selectorQuery.hasNext) {
			this.selectorStore.next();
		}
	}

	/**
	 * Loads the page the list moved to. A page set by the service itself (`resetPage()`, a page pulled in by
	 * `load()`) loads nothing here: whoever starts the list over loads its first page, with what it lists now.
	 */
	public get onScroll$(): Observable<void> {
		return this.selectorQuery.page$.pipe(
			filter(() => !this._quiet),
			concatMap(() => this.load())
		);
	}

	/** Changes the store without `onScroll$` loading a page for it. */
	protected quietly(change: () => void): void {
		const quiet = this._quiet;
		this._quiet = true;
		try {
			change();
		} finally {
			this._quiet = quiet;
		}
	}

	/** Empties the list for what it lists now; the answers to the loads under way are dropped, the search ends. */
	public resetPage() {
		this.requests.invalidate();
		this.term = null;
		this.quietly(() => this.selectorStore.update({ page: 1, data: [] }));
	}

	/**
	 * Lists the results of a search from the first page (`null` or '' ends the search). Offline nothing can be
	 * asked, so the list is left as it is rather than emptied.
	 */
	public async search(searchTerm: string | null): Promise<void> {
		if (this.isOffline()) {
			return;
		}
		this.resetPage();
		await this.load({ searchTerm });
	}

	/**
	 * Puts a window's own filters over the stores' (see `scope`), or takes them back with `null`. The caller starts
	 * the list over (`resetPage()` and `load()`).
	 */
	public setScope(scope: Record<string, unknown> | null): void {
		this.scope = scope ? { ...scope } : null;
	}

	/** Keeps the search of a load that names one (`searchTerm` present, even empty) for the pages that follow. */
	protected remember(options?: { searchTerm?: string }): void {
		if (options && 'searchTerm' in options) {
			this.term = options.searchTerm || null;
		}
	}
}
