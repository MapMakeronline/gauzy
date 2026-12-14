import * as moment from 'moment';
import { Observable } from 'rxjs';
import { ICache, StorageService } from './storage.service';
import { Store } from '../services';
import { hash } from 'hash-it';

export abstract class AbstractCacheService<T> {
	/** GARD: every cache alive in this window, so that a sign-out or a sign-in can empty all of them. */
	private static readonly _instances = new Set<AbstractCacheService<unknown>>();

	/**
	 * GARD: empty every cache, in memory and in localStorage.
	 *
	 * The caches answer for the account that filled them (`/user/me` under the key "me", the day's counts, the
	 * projects and tasks of an employee), and the copy in memory outlives `localStorage.clear()`. A sign-out
	 * followed by a sign-in of another account within the cache's lifetime got the previous user back from here.
	 */
	public static clearAll(): void {
		for (const cache of AbstractCacheService._instances) {
			cache.forget();
		}
	}

	private readonly _DEFAULT_KEY = 'DEFAULT';
	private _duration: number; // Cache duration value in minutes;
	private _prefix: string;
	private _cache: {
		[id: string]: ICache<T>;
	} = {};

	constructor(
		protected _storageService: StorageService<T>,
		protected _store: Store
	) {
		this._duration = 500; // Default cache set to 500 milliseconds
		this._prefix = '';
		AbstractCacheService._instances.add(this);
	}

	/** GARD: drop everything held, whatever a subclass does in `clear()` (the image cache clears on a schedule). */
	private forget(): void {
		this._cache = {};
		try {
			this._storageService.getAllKeys().forEach((key: string) => {
				if (key === this._DEFAULT_KEY || (this._prefix && key.startsWith(this._prefix))) {
					this._storageService.removeItem(key);
				}
			});
		} catch (error) {
			console.error('[Cache] Could not empty the stored cache:', error);
		}
	}

	public getValue(object?: any): Observable<T> {
		const key = object
			? this.prefix.concat(hash(object).toString())
			: this._DEFAULT_KEY;
		const item = this._cache[key]
			? this._cache[key]
			: this._storageService.getItem(key);

		if (!item) {
			return null;
		}
		if (this._store.isOffline) {
			/*
			^_^ Ignore expire date
			 */
		} else if (moment(new Date()).isAfter(item.expiresAt)) {
			return null;
		}
		return item.value;
	}

	public setValue(value: Observable<T>, object?: any) {
		const key = object
			? this.prefix.concat(hash(object).toString())
			: this._DEFAULT_KEY;
		const expiresAt = moment(new Date())
			.add(this._duration, 'milliseconds')
			.toDate();
		this._cache[key] = { expiresAt, value };
		this._storageService.setItem({ key, cache: this._cache[key] });
	}

	public clear() {
		this._cache = {};
		this._storageService.getAllKeys().forEach((key: string) => {
			if (key.includes(this.prefix)) {
				this._storageService.removeItem(key);
			}
		});
	}

	protected get duration(): number {
		return this._duration;
	}

	protected set duration(value: number) {
		this._duration = value;
	}

	protected get prefix(): string {
		return this._prefix;
	}

	protected set prefix(value: string) {
		this._prefix = hash(value).toString().concat('_');
	}
}
