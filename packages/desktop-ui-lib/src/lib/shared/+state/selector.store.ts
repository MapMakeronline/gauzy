import { Store } from '@datorama/akita';
import { ISelector } from '../interfaces/selector.interface';

/**
 * Whether a selection is a whole entry, not only the id of one still to be read from the server (see
 * `SelectorService.selected`).
 */
export function isWholeEntry(selected: unknown): boolean {
	return !!selected && typeof selected === 'object' && Object.keys(selected).length > 1;
}

export abstract class SelectorStore<T> extends Store<ISelector<T>> {
	protected constructor(private readonly initialState: ISelector<T>) {
		super(initialState);
	}

	public updateData(data: T[]): void {
		this.update({ data });
	}

	public updateInfiniteList(list: { data: T[]; total: number }): void {
		const { data, total } = list;
		const { data: items, selected } = this.getValue();
		const merged = [...new Map([...items, ...data].map((item) => [item['id'], item])).values()];
		// A selection known only by its id (see `SelectorService.selected`) becomes the entry once its page is loaded.
		const selectedId = selected?.['id'];
		const arrived = selectedId && !isWholeEntry(selected) ? data.find((item) => item?.['id'] === selectedId) : null;
		this.update({
			data: merged,
			total,
			...(arrived ? { selected: arrived } : {})
		});
	}

	/**
	 * Selects an entry, or the entry with an id among the pages loaded. An id none of them has keeps the entry
	 * selected now if it is that one (the list was started over, e.g. after a search), and empties the selection
	 * otherwise; `SelectorService.selected` reads such an entry from the server instead.
	 */
	public updateSelected(selected: T | string): void {
		if (!selected) {
			this.update({ selected: null });
			return;
		}

		if (typeof selected === 'string') {
			const id = selected;
			const { data, selected: current } = this.getValue();
			selected = data.find((value: any) => id === value.id) ?? (current?.['id'] === id ? current : null);
		}

		this.update({ selected });
	}

	public appendData(selected: T): void {
		if (!selected) {
			return;
		}
		const data = this.getValue().data;
		this.updateData([...new Map([...data, selected].map((item) => [item['id'], item])).values()]);
		this.updateSelected(selected);
	}

	public resetToInitialState(): void {
		this.update(this.initialState);
	}

	public next(): void {
		const current = this.getValue().page;
		this.update({ page: current + 1 });
	}
}
