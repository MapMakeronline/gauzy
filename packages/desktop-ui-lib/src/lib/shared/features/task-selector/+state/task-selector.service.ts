import { Injectable } from '@angular/core';
import { ITask, ITasksStatistics, TaskStatusEnum } from '@gauzy/contracts';
import { TranslateService } from '@ngx-translate/core';
import * as moment from 'moment';
import { TimeTrackerService } from '../../../../time-tracker/time-tracker.service';
import { withoutClosedTasks } from '../../../../time-tracker/open-tasks';
import { tasksNotIn } from '../../../../time-tracker/task-union';
import { SelectorService } from '../../../+state/selector.service';
import { Store, ToastrNotificationService } from '../../../../services';
import { ProjectSelectorQuery } from '../../project-selector/+state/project-selector.query';
import { TeamSelectorQuery } from '../../team-selector/+state/team-selector.query';
import { TaskSelectorQuery } from './task-selector.query';
import { TaskSelectorStore } from './task-selector.store';

/**
 * How many further pages one load pulls in after pages the closed-task filter thinned out. With the page of the
 * task list (`TASK_PAGE_SIZE`, 50 tasks) one load looks through up to 1050 tasks.
 */
const MAX_PAGES_PULLED = 20;

@Injectable({
	providedIn: 'root'
})
export class TaskSelectorService extends SelectorService<ITask> {
	/** How many tasks of the list are the team's only (not assigned to the employee): they are no part of its pages. */
	private ofTeamOnly = 0;

	constructor(
		public readonly taskSelectorStore: TaskSelectorStore,
		public readonly taskSelectorQuery: TaskSelectorQuery,
		private readonly projectSelectorQuery: ProjectSelectorQuery,
		private readonly teamSelectorQuery: TeamSelectorQuery,
		private readonly timeTrackerService: TimeTrackerService,
		private readonly toastrNotifier: ToastrNotificationService,
		private readonly translateService: TranslateService,
		public readonly store: Store
	) {
		super(taskSelectorStore, taskSelectorQuery);
	}

	public get selectedId(): ITask['id'] {
		return this.taskSelectorQuery.selectedId;
	}

	public async addNewTask(title: ITask['title']): Promise<void> {
		if (!title) {
			return;
		}
		this.taskSelectorStore.setLoading(true);
		const { tenantId, organizationId, user, statuses } = this.store;
		const taskStatus = statuses.find((status) => status.isInProgress);
		// GARD: the project the list shows the tasks of: in the change dialog the one chosen there (`scope`), not the
		// one the timer runs with. A task added in the dialog under another project used to be created in the
		// running project, and Apply then took it out again (a project and a task of two projects).
		const scoped = this.scope && 'projectId' in this.scope;
		const projectId = scoped ? ((this.scope.projectId as string) ?? null) : this.projectSelectorQuery.selectedId;
		const data = {
			tenantId,
			organizationId,
			projectId
		};
		try {
			const member = { ...user.employee };
			const task: any = await this.timeTrackerService.saveNewTask(data, {
				title,
				organizationId,
				tenantId,
				taskStatus,
				status: TaskStatusEnum.IN_PROGRESS,
				dueDate: moment().add(1, 'day').utc().toDate(),
				estimate: 3600,
				...(member.id && { members: [member] }),
				...(projectId && { projectId })
			});
			this.taskSelectorStore.appendData(task);
			this.toastrNotifier.success(this.translateService.instant('TIMER_TRACKER.TOASTR.TASK_ADDED'));
			this.taskSelectorStore.setError(null);
		} catch (error) {
			console.error('ERROR', error);
			this.taskSelectorStore.setError(error);
		} finally {
			this.taskSelectorStore.setLoading(false);
		}
	}

	protected override isOffline(): boolean {
		return !!this.store.isOffline;
	}

	/** The filters every request for tasks carries: the employee's tasks in the organization. */
	private whose() {
		const {
			organizationId,
			tenantId,
			user: {
				employee: { id: employeeId }
			}
		} = this.store;
		return { organizationId, tenantId, employeeId };
	}

	/**
	 * The task with this id, read the way the list is (the employee's own tasks), whatever its project: the caller
	 * decides whether it goes with the project selected.
	 */
	protected override fetchById(id: string): Promise<ITask | null> {
		if (this.isOffline()) {
			return Promise.reject(new Error('offline'));
		}
		const one = { id, take: 1, skip: 1, searchTerm: undefined };
		const found = ({ items }: { items: ITask[] }) => items?.find((task) => task?.id === id) ?? null;
		return this.timeTrackerService
			.getPaginatedTasks({ ...this.whose(), ...one })
			.then(found)
			.then((task) => {
				// GARD: the list also offers the tasks of the team chosen, whoever they are assigned to.
				const organizationTeamId = this.teamListed();
				if (task || !organizationTeamId) {
					return task;
				}
				const { employeeId: _whoever, ...organization } = this.whose();
				return this.timeTrackerService
					.getPaginatedTasks({ ...organization, organizationTeamId, ...one })
					.then(found)
					.catch(() => null); // not allowed to read the tasks of others: the list does not offer it then
			});
	}

	/** The team whose tasks the list shows: the one a window put over the main window's (`setScope()`), or that one. */
	private teamListed(): string | null {
		const scoped = this.scope && 'organizationTeamId' in this.scope;
		return ((scoped ? this.scope.organizationTeamId : this.teamSelectorQuery.selectedId) as string) || null;
	}

	public override resetPage(): void {
		this.ofTeamOnly = 0;
		super.resetPage();
	}

	/**
	 * Loads the page the list is on.
	 *
	 * The tasks asked for are those of the project and team selected in the main window, or of the ones a window
	 * put over them (`setScope()`, the change dialog), with the search under way (`options.searchTerm`, kept for the
	 * pages that follow).
	 *
	 * GARD: done and cancelled tasks stay out of the list. A page that lost tasks to that filter is followed, in the
	 * same load and with the same filters, by the next pages, until the list is as long as the pages loaded or the
	 * server has no more: the list never looks empty while open tasks remain (a project may have 4 open tasks out
	 * of 108). The filter stays in the timer: the server can only keep the statuses it is told to, and such an
	 * allow list would hide a team's own statuses.
	 *
	 * The pages are 50 tasks long (`TASK_PAGE_SIZE`): with 10 a page that project took 11 requests for pages on
	 * every reload of the list, now 3.
	 *
	 * GARD: with a team, the list is the tasks assigned to the employee AND the tasks of the team. It used to be the
	 * tasks that are both, which left out a task of the employee in a project, without a team ("no tasks"). The
	 * pages are those of the employee's tasks, as without a team; the team's other tasks are read whole with the
	 * first page and listed after them.
	 */
	public async load(options?: { searchTerm?: string; projectId?: string }): Promise<void> {
		const isCurrent = this.requests.start(() => this.store.organizationId);
		try {
			this.taskSelectorStore.setLoading(true);
			if (this.store.isOffline) {
				this.taskSelectorStore.setLoading(false);
				console.warn('Offline mode: Unable to fetch tasks from the server.');
				return;
			}

			this.remember(options);
			const { searchTerm: _named, ...filters } = options || {};
			const { limit } = this.taskSelectorQuery;
			const { organizationTeamId, ...listed } = {
				...this.whose(),
				projectId: this.projectSelectorQuery.selectedId,
				organizationTeamId: this.teamSelectorQuery.selectedId,
				...this.scope,
				...filters,
				searchTerm: this.term ?? undefined,
				take: limit
			};
			let page = this.taskSelectorQuery.page;
			const isFirstPage = page <= 1;
			for (let pulled = 0; ; pulled++) {
				const request = { ...listed, skip: page };
				const { total, items } = await this.timeTrackerService.getPaginatedTasks(request);
				if (!isCurrent()) {
					return; // for a list emptied since, or another organization
				}
				const tasks = withoutClosedTasks(items, this.store.statuses);
				if (tasks.length) {
					// The time worked on the tasks is an extra: a list without it is better than no list.
					let statistics: ITasksStatistics[] = [];
					try {
						statistics = await this.timeTrackerService.getTasksStatistics({
							...request,
							taskIds: tasks.map((task) => task.id)
						});
					} catch (error) {
						console.warn('The statistics of the tasks could not be read', error);
					}
					if (!isCurrent()) {
						return;
					}
					const data = this.merge(tasks, statistics ?? []);
					this.taskSelectorStore.updateInfiniteList({ data, total });
				} else if (items?.length) {
					this.taskSelectorStore.updateInfiniteList({ data: [], total });
				} else if (page <= 1) {
					this.taskSelectorStore.update({ data: [], total: 0 });
				}
				const lostTasks = tasks.length < (items?.length ?? 0);
				const isShort = this.taskSelectorQuery.data.length - this.ofTeamOnly < page * limit;
				const hasNext = page * limit < (total ?? 0);
				if (!lostTasks || !isShort || !hasNext || pulled >= MAX_PAGES_PULLED) {
					break;
				}
				// The next page, for this load only: `onScroll$` loads nothing for it (it would not know the filters).
				page++;
				const next = Math.max(this.taskSelectorQuery.page, page);
				this.quietly(() => this.taskSelectorStore.update({ page: next }));
			}
			if (organizationTeamId && isFirstPage && !(await this.loadTasksOfTeam(listed, organizationTeamId, isCurrent))) {
				return;
			}
			this.taskSelectorStore.setError(null);
		} catch (error) {
			if (!isCurrent()) {
				return;
			}
			this.toastrNotifier.error(error.message || 'An error occurred while fetching tasks.');
			this.taskSelectorStore.setError(error);
		} finally {
			this.taskSelectorStore.setLoading(false);
		}
	}

	/**
	 * Adds the open tasks of the team that the list does not have yet (those not assigned to the employee) after the
	 * employee's. The number of tasks the pages count (`total`) stays the employee's. A team whose tasks cannot be
	 * read (an employee who may not read the tasks of others) adds nothing: the list is the employee's own tasks.
	 *
	 * @returns `false` when the list was started over meanwhile: the caller stops as well.
	 */
	private async loadTasksOfTeam(
		listed: { organizationId: string; tenantId: string; employeeId: string; take: number; [filter: string]: unknown },
		organizationTeamId: string,
		isCurrent: () => boolean
	): Promise<boolean> {
		const { employeeId, ...ofAnyone } = listed;
		const take = listed.take;
		let tasks: ITask[] = [];
		try {
			for (let page = 1; page <= MAX_PAGES_PULLED + 1; page++) {
				const request = { ...ofAnyone, organizationTeamId, searchTerm: this.term ?? undefined, take, skip: page };
				const { items, total } = await this.timeTrackerService.getPaginatedTasks(request);
				if (!isCurrent()) {
					return false;
				}
				tasks = tasks.concat(items ?? []);
				if (!items?.length || tasks.length >= (total ?? 0)) {
					break;
				}
			}
		} catch (error) {
			console.warn('The tasks of the team could not be read', error);
			return isCurrent();
		}
		const others = tasksNotIn(withoutClosedTasks(tasks, this.store.statuses), this.taskSelectorQuery.data);
		if (!others.length) {
			return true;
		}
		let statistics: ITasksStatistics[] = [];
		try {
			statistics = await this.timeTrackerService.getTasksStatistics({
				...listed,
				organizationTeamId,
				taskIds: others.map((task) => task.id)
			});
		} catch (error) {
			console.warn('The statistics of the tasks could not be read', error);
		}
		if (!isCurrent()) {
			return false;
		}
		const data = this.merge(others, statistics ?? []);
		const before = this.taskSelectorQuery.data.length;
		this.taskSelectorStore.updateInfiniteList({ data, total: this.taskSelectorQuery.total ?? 0 });
		this.ofTeamOnly += this.taskSelectorQuery.data.length - before;
		return true;
	}

	public merge(tasks: ITask[], statistics: ITasksStatistics[]): (ITask & ITasksStatistics)[] {
		let arr: (ITask & ITasksStatistics)[] = [];
		arr = arr.concat(statistics, tasks);
		return arr.reduce((result, current) => {
			const existing = result.find((item: any) => item.id === current.id);
			if (existing) {
				const updatedAtMoment = moment(existing?.updatedAt, moment.ISO_8601).utc(true);
				const merged = {
					...existing,
					...current,
					...(updatedAtMoment.isAfter(current?.updatedAt)
						? {
							updatedAt: updatedAtMoment.toISOString()
						}
						: {})
				};
				// Replace the existing item in result
				const index = result.indexOf(existing);
				result[index] = merged;
			} else {
				result.push(current);
			}
			return result.filter((task) => !!task?.id);
		}, []);
	}
}
