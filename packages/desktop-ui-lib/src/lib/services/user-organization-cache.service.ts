import { Injectable } from '@angular/core';
import { AbstractCacheService } from './abstract-cache.service';
import { IUserOrganization } from '@gauzy/contracts';
import { StorageService } from './storage.service';
import { Store } from '../services';

@Injectable({
	providedIn: 'root',
})
export class UserOrganizationCacheService extends AbstractCacheService<IUserOrganization> {
	constructor(
		protected _storageService: StorageService<IUserOrganization>,
		protected _store: Store
	) {
		super(_storageService, _store);
		this.prefix = UserOrganizationCacheService.name.toString();
		// Short: the organization's settings (required task, screenshots, limits...) come with the user; a day-long
		// cache (kept on disk, so through restarts) made a change on the web reach the timer up to a day late.
		this.duration = 5 * 60 * 1000; // 5 minutes
	}
}
