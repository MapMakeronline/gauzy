import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, type SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { NbButtonModule, NbIconModule, NbTooltipModule } from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { BaseEntityEnum, EntitySubscriptionTypeEnum, ID, IEntitySubscription, IOrganization, IPagination } from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { Store, ToastrService } from '@gauzy/ui-core/core';

/** The signed-in person's subscription among a task's, if any. */
export function mySubscription(subscriptions: IEntitySubscription[], employeeId?: ID | null): IEntitySubscription | undefined {
	return employeeId ? subscriptions.find((s) => s.employeeId === employeeId) : undefined;
}

/**
 * Follow a task, as Hubstaff Tasks' Followers: one small button, "Follow" or "Following (n)". A follower hears of the
 * task's changes (where the platform's follower notifications are on).
 */
@Component({
	selector: 'ga-task-follow',
	standalone: true,
	imports: [CommonModule, NbButtonModule, NbIconModule, NbTooltipModule, TranslatePipe],
	template: `
		@if (employeeId) {
			<button
				nbButton
				ghost
				size="tiny"
				[status]="mine ? 'primary' : 'basic'"
				[attr.aria-pressed]="!!mine"
				[disabled]="busy"
				[nbTooltip]="'TASK_VIEW.FOLLOW.HINT' | translate"
				(click)="toggle()"
			>
				<nb-icon [icon]="mine ? 'eye' : 'eye-outline'"></nb-icon>
				{{ (mine ? 'TASK_VIEW.FOLLOW.FOLLOWING' : 'TASK_VIEW.FOLLOW.FOLLOW') | translate }}
				@if (count) {<span class="count">({{ count }})</span>}
			</button>
		}
	`,
	styles: [`.count { margin-left: 0.25rem; }`],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class TaskFollowComponent implements OnChanges {
	private readonly _http = inject(HttpClient);
	private readonly _store = inject(Store);
	private readonly _toastr = inject(ToastrService);
	private readonly _cdr = inject(ChangeDetectorRef);

	@Input() taskId: ID;
	@Input() organization: IOrganization | null = null;

	subscriptions: IEntitySubscription[] = [];
	busy = false;

	get employeeId(): ID | undefined {
		const user = this._store.user;
		return user?.employee?.id || user?.employeeId;
	}

	get mine(): IEntitySubscription | undefined {
		return mySubscription(this.subscriptions, this.employeeId);
	}

	get count(): number {
		return this.subscriptions.length;
	}

	ngOnChanges(changes: SimpleChanges): void {
		if (changes['taskId'] || changes['organization']) void this.load();
	}

	private scope() {
		return { organizationId: this.organization?.id, tenantId: this.organization?.tenantId };
	}

	async load(): Promise<void> {
		if (!this.taskId || !this.organization) return;
		try {
			const page = await firstValueFrom(
				this._http.get<IPagination<IEntitySubscription>>(`${API_PREFIX}/entity-subscription`, {
					params: toParams({ where: { ...this.scope(), entity: BaseEntityEnum.Task, entityId: this.taskId } })
				})
			);
			this.subscriptions = page?.items || [];
		} catch {
			this.subscriptions = [];
		}
		this._cdr.markForCheck();
	}

	async toggle(): Promise<void> {
		if (this.busy || !this.taskId) return;
		this.busy = true;
		this._cdr.markForCheck();
		try {
			const mine = this.mine;
			if (mine) {
				await firstValueFrom(
					this._http.delete(`${API_PREFIX}/entity-subscription/${mine.id}`, { params: toParams(this.scope()) })
				);
			} else {
				await firstValueFrom(
					this._http.post(`${API_PREFIX}/entity-subscription`, {
						...this.scope(),
						entity: BaseEntityEnum.Task,
						entityId: this.taskId,
						type: EntitySubscriptionTypeEnum.MANUAL
					})
				);
			}
			await this.load();
		} catch (error) {
			this._toastr.danger(error);
		} finally {
			this.busy = false;
			this._cdr.markForCheck();
		}
	}
}
