import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, EventEmitter, OnInit, Output, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { distinctUntilChanged, filter } from 'rxjs/operators';
import { IOrganization, IUser, PermissionsEnum } from '@gauzy/contracts';
import {
	NavigationService,
	OrganizationContextService,
	Store,
	UsersOrganizationsService
} from '@gauzy/ui-core/core';
import { SwitcherChoice, switcherChoices } from './switcher-choices';

/**
 * [GARD] The organizations of the current workspace, inside the top-left switcher ("Obszar roboczy").
 *
 * This is the organization switch that used to sit in the header's top-right corner (the round letter
 * avatar). The header keeps a HIDDEN copy of `ga-organization-selector`, because that component also
 * picks the organization at start-up and follows `?organizationId=` in the address; this list only
 * offers the choice and switches the same way the header did (`POST /auth/switch-organization` through
 * OrganizationContextService, then `organizationId` in the address).
 */
@Component({
	selector: 'ga-organization-switch-list',
	templateUrl: './organization-switch-list.component.html',
	styleUrls: ['./organization-switch-list.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	standalone: false
})
export class OrganizationSwitchListComponent implements OnInit {
	private readonly _store = inject(Store);
	private readonly _usersOrganizationsService = inject(UsersOrganizationsService);
	private readonly _organizationContextService = inject(OrganizationContextService);
	private readonly _navigationService = inject(NavigationService);
	private readonly _cd = inject(ChangeDetectorRef);
	private readonly _destroyRef = inject(DestroyRef);

	/** Emitted after a switch went through, so the panel can close. */
	@Output() switched = new EventEmitter<IOrganization>();

	public choices: SwitcherChoice[] = [];
	public loading = true;
	public failed = false;
	public switchingId: string | null = null;
	/** Without CHANGE_SELECTED_ORGANIZATION the API refuses the switch: the list is then read-only. */
	get canSwitch(): boolean {
		return this._store.hasPermission(PermissionsEnum.CHANGE_SELECTED_ORGANIZATION);
	}

	private organizations: IOrganization[] = [];
	private selectedId: string | null = null;

	ngOnInit(): void {
		this._store.selectedOrganization$
			.pipe(
				distinctUntilChanged((a, b) => a?.id === b?.id),
				takeUntilDestroyed(this._destroyRef)
			)
			.subscribe((organization) => {
				this.selectedId = organization?.id ?? null;
				this.rebuild();
			});

		this._store.user$
			.pipe(
				filter((user: IUser) => !!user?.id),
				distinctUntilChanged((a, b) => a?.id === b?.id && a?.tenantId === b?.tenantId),
				takeUntilDestroyed(this._destroyRef)
			)
			.subscribe((user) => this.load(user));
	}

	private async load(user: IUser): Promise<void> {
		this.loading = true;
		this.failed = false;
		this._cd.markForCheck();
		try {
			const { items = [] } = await this._usersOrganizationsService.getAll(['organization'], {
				userId: user.id,
				tenantId: user.tenantId
			});
			this.organizations = items.map(({ organization }) => organization).filter(Boolean);
		} catch (error) {
			console.warn('[GARD] Organization list for the switcher failed to load:', error);
			this.organizations = [];
			this.failed = true;
		}
		this.loading = false;
		this.rebuild();
	}

	private rebuild(): void {
		// The organization in use is always listed, even before (or without) the list request.
		const current = this._store.selectedOrganization;
		const all = current && !this.organizations.some((o) => o.id === current.id) ? [current, ...this.organizations] : this.organizations;
		this.choices = switcherChoices(all, this.selectedId);
		this._cd.markForCheck();
	}

	async select(choice: SwitcherChoice): Promise<void> {
		if (!this.canSwitch || choice.current || this.switchingId) {
			return;
		}
		const organization = this.organizations.find((o) => o.id === choice.id);
		if (!organization) {
			return;
		}
		this.switchingId = choice.id;
		this._cd.markForCheck();
		try {
			const ok = await this._organizationContextService.switchOrganization(organization);
			if (ok) {
				await this._navigationService.updateQueryParams({ organizationId: organization.id });
				this.switched.emit(organization);
			}
		} finally {
			this.switchingId = null;
			this._cd.markForCheck();
		}
	}
}
