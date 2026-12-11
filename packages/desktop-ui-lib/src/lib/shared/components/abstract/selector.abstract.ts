import { Directive, OnDestroy } from '@angular/core';
import { ControlValueAccessor } from '@angular/forms';
import { BehaviorSubject, combineLatest, defer, Observable, Subject, Subscription } from 'rxjs';
import { debounceTime, distinctUntilChanged, map, switchMap } from 'rxjs/operators';
import { SelectorService } from '../../+state/selector.service';

@Directive()
export abstract class AbstractSelectorComponent<T> implements ControlValueAccessor, OnDestroy {
	public search$: Subject<string>;
	private onChange: (value: any) => void;
	private onTouched: () => void;
	protected isDisabled$: BehaviorSubject<boolean>;
	protected subscriptions: Subscription = new Subscription();

	// Flag to control whether to update the store
	protected useStore: boolean = true;

	/**
	 * In a form (the change dialog of a running timer): what the form has chosen, which is not what the store has
	 * (the store keeps what the timer runs with until "Apply"). `undefined` outside a form.
	 */
	private readonly formChoice$ = new BehaviorSubject<{ id: string | null; entry: T | null } | undefined>(undefined);

	/** The selector's list and selection. */
	protected abstract get selector(): SelectorService<T>;

	/** The id shown as chosen: the form's inside a form, the store's otherwise. */
	public readonly selectedId$: Observable<string | null> = defer(() =>
		combineLatest([this.selector.selectorQuery.selected$, this.formChoice$])
	).pipe(map(([selected, choice]) => (choice ? choice.id : ((selected as any)?.id ?? null))));

	/**
	 * The entries offered: the pages loaded, and the entry chosen when none of them has it (a project found by a
	 * search is not on the first page; without its entry the field would show as empty). During a search only its
	 * results are listed.
	 */
	public readonly items$: Observable<T[]> = defer(() =>
		combineLatest([this.selector.selectorQuery.data$, this.selector.selectorQuery.selected$, this.formChoice$])
	).pipe(
		map(([data, selected, choice]) => {
			const items = data ?? [];
			const chosen: any = choice ? choice.entry : selected;
			if (!chosen?.id || this.selector.searchTerm || items.some((item: any) => item?.id === chosen.id)) {
				return items;
			}
			return [...items, chosen];
		})
	);

	// Abstract members to be implemented in derived classes
	public abstract data$: Observable<T[]>;
	public abstract selected$: Observable<T>;
	public abstract isLoading$: Observable<boolean>;
	public abstract disabled$: Observable<boolean>;
	public abstract hasPermission$: Observable<boolean>;

	constructor() {
		this.search$ = new Subject<string>();
		this.isDisabled$ = new BehaviorSubject<boolean>(false);
	}

	ngOnDestroy(): void {
		this.subscriptions.unsubscribe();
		this.search$.complete();
		this.isDisabled$.complete();
		this.formChoice$.complete();
	}

	// Handle value change
	public change(value: string): void {
		if (!this.useStore) {
			this.setFormChoice(value);
		}
		this.onChange?.(value); // Notify the form control
		this.onTouched?.();
		this.updateSelected(value); // Update the store only if useStore is true
	}

	// Implement ControlValueAccessor methods
	public writeValue(value: string): void {
		this.useStore = false; // Disable store updates when used in a form
		this.setFormChoice(value); // also an empty value: the form cleared the field
	}

	/** Keeps the form's choice with its entry, so the field shows it whatever the list holds later. */
	private setFormChoice(id: string | null): void {
		const previous = this.formChoice$.value;
		const entry = id ? (this.selector.find(id) ?? (previous?.id === id ? previous.entry : null)) : null;
		this.formChoice$.next({ id: id || null, entry });
	}

	public registerOnChange(fn: any): void {
		this.onChange = fn;
	}

	public registerOnTouched(fn: any): void {
		this.onTouched = fn;
	}

	public setDisabledState(isDisabled: boolean): void {
		this.isDisabled$.next(isDisabled);
	}

	// Abstract method to update selected item
	protected abstract updateSelected(value: string): void;

	// Common search handling logic
	protected handleSearch(service: SelectorService<T>): void {
		const sub = this.search$
			.pipe(
				debounceTime(300),
				distinctUntilChanged(),
				switchMap((searchTerm) => service.search(searchTerm))
			)
			.subscribe();

		this.subscriptions.add(sub);
	}
}
