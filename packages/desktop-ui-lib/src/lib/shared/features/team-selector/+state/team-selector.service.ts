import { Injectable } from '@angular/core';
import { IOrganizationTeam } from '@gauzy/contracts';
import { TimeTrackerService } from '../../../../time-tracker/time-tracker.service';
import { SelectorService } from '../../../+state/selector.service';
import { Store, ToastrNotificationService } from '../../../../services';
import { ProjectSelectorQuery } from '../../project-selector/+state/project-selector.query';
import { TeamSelectorQuery } from './team-selector.query';
import { TeamSelectorStore } from './team-selector.store';
import { isTeamOfAnother, teamsOfEmployee } from '../../../../time-tracker/team-membership';
import { SelectorElectronService } from '../../../services/selector-electron.service';

@Injectable({
	providedIn: 'root'
})
export class TeamSelectorService extends SelectorService<IOrganizationTeam> {
	constructor(
		private readonly teamSelectorStore: TeamSelectorStore,
		private readonly teamSelectorQuery: TeamSelectorQuery,
		private readonly projectSelectorQuery: ProjectSelectorQuery,
		private readonly timeTrackerService: TimeTrackerService,
		private readonly toastrNotifier: ToastrNotificationService,
		private readonly store: Store,
		private readonly selectorElectronService?: SelectorElectronService
	) {
		super(teamSelectorStore, teamSelectorQuery);
	}

	public get selectedId(): IOrganizationTeam['id'] {
		return this.teamSelectorQuery.selectedId;
	}

	protected override isOffline(): boolean {
		return !!this.store.isOffline;
	}

	/**
	 * GARD: a team chosen earlier (kept in the settings) that is no longer the employee's is taken out of the
	 * selection, here and in the settings the timer starts with: time is not logged for a team of others.
	 */
	private dropTeamOfAnother(employeeId: string): void {
		const selected = this.teamSelectorQuery.selected;
		if (!selected?.id || !isTeamOfAnother(selected, employeeId)) {
			return;
		}
		this.teamSelectorStore.updateSelected(null);
		try {
			this.selectorElectronService?.update({ organizationTeamId: null });
		} catch (error) {
			console.warn('[TeamSelector] The team taken out of the selection could not be saved', error);
		}
	}

	public async load(options?: { searchTerm?: string; projectId?: string }): Promise<void> {
		const isCurrent = this.requests.start(() => this.store.organizationId);
		try {
			this.teamSelectorStore.setLoading(true);
			if (this.store.isOffline) {
				console.warn('Cannot load teams while offline.');
				this.teamSelectorStore.setLoading(false);
				return;
			}
			this.remember(options);
			const { searchTerm: _named, ...filters } = options || {};
			const {
				organizationId,
				tenantId,
				user: {
					employee: { id: employeeId }
				}
			} = this.store;
			const request = {
				organizationId,
				tenantId,
				employeeId,
				projectId: this.projectSelectorQuery.selectedId,
				...this.scope,
				...filters,
				// the search under way, for every page of its results
				name: this.term ?? undefined,
				take: this.teamSelectorQuery.limit,
				skip: this.teamSelectorQuery.page
			};
			const { items, total: found } = await this.timeTrackerService.getPaginatedTeams(request);
			if (!isCurrent()) {
				return; // for a list emptied since, or another organization
			}
			// GARD: only the employee's own teams are offered. The server is asked for them (`members.employeeId`);
			// a team that comes with its members and without the employee among them is left out all the same.
			const data = teamsOfEmployee(items, employeeId);
			const total = Math.max(0, (found ?? 0) - ((items?.length ?? 0) - data.length));
			this.teamSelectorStore.updateInfiniteList({ data, total });
			this.dropTeamOfAnother(employeeId);
			this.teamSelectorStore.setError(null);
		} catch (error) {
			if (!isCurrent()) {
				return;
			}
			this.toastrNotifier.error(error.message || 'An error occurred while fetching teams.');
			this.teamSelectorStore.setError(error);
		} finally {
			this.teamSelectorStore.setLoading(false);
		}
	}
}
