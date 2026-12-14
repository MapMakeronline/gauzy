import { Injectable } from '@angular/core';
import { StoreConfig } from '@datorama/akita';
import { ITask } from '@gauzy/contracts';
import { SelectorStore } from '../../../+state/selector.store';
import { ISelector } from '../../../interfaces/selector.interface';

export type ITaskSelectorState = ISelector<ITask>;

/**
 * GARD: how many tasks one page of the task list holds. The other lists take 10; the task list drops done and
 * cancelled tasks after reading them (see `TaskSelectorService.load`), so with small pages a project with many
 * closed tasks took dozens of requests on every reload.
 */
export const TASK_PAGE_SIZE = 50;

export function createInitialState(): ITaskSelectorState {
	return {
		hasPermission: false,
		selected: null,
		data: [],
		total: 0,
		page: 1,
		limit: TASK_PAGE_SIZE
	};
}

@StoreConfig({ name: '_taskSelector' })
@Injectable({ providedIn: 'root' })
export class TaskSelectorStore extends SelectorStore<ITask> {
	constructor() {
		super(createInitialState());
	}
}
