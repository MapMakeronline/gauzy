import { Injectable } from '@angular/core';
import { ID, IOrganizationProject, IOrganizationProjectCreateInput, ProjectOwnerEnum } from '@gauzy/contracts';
import { TranslateService } from '@ngx-translate/core';
import { TimeTrackerService } from '../../../../time-tracker/time-tracker.service';
import { SelectorService } from '../../../+state/selector.service';
import { Store, ToastrNotificationService } from '../../../../services';
import { ClientSelectorQuery } from '../../client-selector/+state/client-selector.query';
import { TeamSelectorQuery } from '../../team-selector/+state/team-selector.query';
import { ProjectSelectorQuery } from './project-selector.query';
import { ProjectSelectorStore } from './project-selector.store';

@Injectable({
	providedIn: 'root'
})
export class ProjectSelectorService extends SelectorService<IOrganizationProject> {
	constructor(
		public readonly projectSelectorStore: ProjectSelectorStore,
		public readonly projectSelectorQuery: ProjectSelectorQuery,
		public readonly clientSelectorQuery: ClientSelectorQuery,
		public readonly teamSelectorQuery: TeamSelectorQuery,
		private readonly timeTrackerService: TimeTrackerService,
		private readonly store: Store,
		private readonly toastrNotifier: ToastrNotificationService,
		private readonly translateService: TranslateService
	) {
		super(projectSelectorStore, projectSelectorQuery);
	}

	public get selectedId(): ID {
		return this.projectSelectorQuery.selectedId;
	}

	/**
	 * Adds a new project with the specified name.
	 *
	 * @param {IOrganizationProject['name']} name - The name of the project to add.
	 */
	public async addProject(name: IOrganizationProject['name']): Promise<void> {
		this.projectSelectorStore.setLoading(true);
		const { tenantId, user, organizationId } = this.store;

		try {
			// Define the input for creating a new project
			const input: Partial<IOrganizationProjectCreateInput> = {
				name,
				organizationId,
				tenantId,
				owner: ProjectOwnerEnum.CLIENT,
				organizationContactId: this.clientSelectorQuery.selectedId || undefined,
				memberIds: user.employee.id ? [user.employee.id] : []
			};

			// Create the project
			const project = await this.timeTrackerService.createNewProject(input, user);
			// Add the project to the store
			this.projectSelectorStore.appendData(project);
			this.toastrNotifier.success(this.translateService.instant('TIMER_TRACKER.TOASTR.PROJECT_ADDED'));
			this.projectSelectorStore.setError(null);
		} catch (error) {
			console.error(error);
			this.projectSelectorStore.setError(error);
		} finally {
			this.projectSelectorStore.setLoading(false);
		}
	}

	protected override isOffline(): boolean {
		return !!this.store.isOffline;
	}

	/**
	 * The project with this id, read the way the list is (the employee's own projects), whatever the client and
	 * team selected: a project chosen through a search is not on the first pages of the list.
	 */
	protected override fetchById(id: string): Promise<IOrganizationProject | null> {
		if (this.isOffline()) {
			return Promise.reject(new Error('offline'));
		}
		const {
			organizationId,
			tenantId,
			user: {
				employee: { id: employeeId }
			}
		} = this.store;
		return this.timeTrackerService
			.getPaginatedProjects({ organizationId, tenantId, employeeId, id, skip: 1, take: 1 })
			.then(({ items }) => items?.find((project) => project?.id === id) ?? null);
	}

	public async load(options?: {
		searchTerm?: string;
		organizationContactId?: string;
		/** Ignored: the team does not narrow the projects (see below). */
		organizationTeamId?: string;
	}): Promise<void> {
		const isCurrent = this.requests.start(() => this.store.organizationId);
		try {
			this.projectSelectorStore.setLoading(true);

			if (this.store.isOffline) {
				console.log('[ProjectSelector]: Skipped fetching projects because app is offline.');
				this.projectSelectorStore.setLoading(false);
				return;
			}

			// A typed search stays the list's until it ends (`null`): the next pages of a search are of that search.
			this.remember(options);
			// (the team named by a caller or by a window's scope is left out, see below)
			const { searchTerm: _named, organizationTeamId: _team, ...filters } = options || {};
			const { organizationTeamId: _scopedTeam, ...scope } = (this.scope || {}) as Record<string, unknown>;
			const {
				organizationId,
				tenantId,
				user: {
					employee: { id: employeeId }
				}
			} = this.store;
			// The team does not narrow the projects: a team is picked for a project (the team list follows the
			// project), and a team kept from an earlier session used to leave the project list empty.
			const request = {
				organizationId,
				tenantId,
				employeeId,
				organizationContactId: this.clientSelectorQuery.selectedId,
				...scope,
				...filters,
				// the search under way, for every page of its results
				name: this.term,
				skip: this.projectSelectorQuery.page,
				take: this.projectSelectorQuery.limit
			};
			const { items: data, total } = await this.timeTrackerService.getPaginatedProjects(request);
			if (!isCurrent()) {
				return; // for a list emptied since, or another organization
			}
			this.projectSelectorStore.updateInfiniteList({ data, total });
			this.projectSelectorStore.setError(null);
		} catch (error) {
			if (!isCurrent()) {
				return;
			}
			this.toastrNotifier.error(error.message || 'An error occurred while fetching projects.');
			this.projectSelectorStore.setError(error);
		} finally {
			this.projectSelectorStore.setLoading(false);
		}
	}
}
