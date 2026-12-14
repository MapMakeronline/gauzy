import { Injectable } from '@angular/core';
import { AbstractCacheService } from './abstract-cache.service';
import { IPagination, ITask } from '@gauzy/contracts';
import { StorageService } from './storage.service';
import { Store } from '../services';

@Injectable({
	providedIn: 'root',
})
export class TaskCacheService extends AbstractCacheService<ITask[] | IPagination<ITask>> {
	constructor(
		protected _storageService: StorageService<ITask[] | IPagination<ITask>>,
		protected _store: Store
	) {
		super(_storageService, _store);
		this.prefix = TaskCacheService.name.toString();
		// GARD: 30 seconds, not one day. The timer stays open all day in the tray, and a task closed or added
		// elsewhere (web, another person) has to show up in its lists. Offline the cache is read whatever its age.
		this.duration = 30 * 1000;
	}
}
