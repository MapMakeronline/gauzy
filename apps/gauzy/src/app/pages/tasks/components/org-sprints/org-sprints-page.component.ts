import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { NbButtonModule, NbProgressBarModule, NbSpinnerModule } from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { filter } from 'rxjs/operators';
import * as moment from 'moment-timezone';
import { ID, IOrganization, IOrganizationProject, IOrganizationSprint, IPagination, ITask } from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { Store, ToastrService } from '@gauzy/ui-core/core';
import { isFinished, progressOf, sectionsOf, tasksShown } from './org-sprints.utils';

/**
 * Tasks → Sprints, as Hubstaff Tasks' Sprints page: the current and next sprints of every project the reader can see,
 * each with its dates, progress and tasks, mine or everyone's.
 */
@Component({
	selector: 'ga-org-sprints-page',
	standalone: true,
	imports: [CommonModule, RouterModule, NbButtonModule, NbProgressBarModule, NbSpinnerModule, TranslatePipe],
	templateUrl: './org-sprints-page.component.html',
	styleUrls: ['./org-sprints-page.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class OrgSprintsPageComponent implements OnInit {
	private readonly _http = inject(HttpClient);
	private readonly _store = inject(Store);
	private readonly _toastr = inject(ToastrService);
	private readonly _cdr = inject(ChangeDetectorRef);
	private readonly _destroyRef = inject(DestroyRef);

	loading = false;
	mineOnly = false;
	current: IOrganizationSprint[] = [];
	next: IOrganizationSprint[] = [];
	private projects = new Map<ID, string>();

	readonly isFinished = isFinished;

	get employeeId(): ID | undefined {
		const user = this._store.user;
		return user?.employee?.id || user?.employeeId;
	}

	ngOnInit(): void {
		this._store.selectedOrganization$
			.pipe(
				filter((o) => !!o),
				takeUntilDestroyed(this._destroyRef)
			)
			.subscribe((organization) => void this.load(organization));
	}

	async load(organization: IOrganization): Promise<void> {
		const scope = { organizationId: organization.id, tenantId: organization.tenantId };
		this.loading = true;
		this._cdr.markForCheck();
		try {
			const [projects, sprints] = await Promise.all([
				firstValueFrom(
					this._http.get<IPagination<IOrganizationProject>>(`${API_PREFIX}/organization-projects`, {
						params: toParams({ where: scope })
					})
				),
				firstValueFrom(
					this._http.get<IPagination<IOrganizationSprint>>(`${API_PREFIX}/organization-sprint`, {
						params: {
							data: JSON.stringify({
								findInput: scope,
								relations: ['tasks', 'tasks.members', 'tasks.members.user', 'tasks.taskStatus']
							})
						}
					})
				)
			]);
			this.projects = new Map((projects?.items || []).map((p) => [p.id, p.name]));
			const sections = sectionsOf(sprints?.items || [], new Set(this.projects.keys()), new Date());
			this.current = sections.current;
			this.next = sections.next;
		} catch (error) {
			this._toastr.danger(error);
		} finally {
			this.loading = false;
			this._cdr.markForCheck();
		}
	}

	projectName(sprint: IOrganizationSprint): string {
		return this.projects.get(sprint.projectId) || '';
	}

	tasks(sprint: IOrganizationSprint): ITask[] {
		return tasksShown(sprint, this.mineOnly, this.employeeId);
	}

	progress(sprint: IOrganizationSprint) {
		return progressOf(this.tasks(sprint));
	}

	dates(sprint: IOrganizationSprint): string {
		const f = (d?: Date) => (d ? moment(d).format('DD.MM') : '?');
		return `${f(sprint.startDate)} – ${f(sprint.endDate)}`;
	}

	people(task: ITask): string {
		return (task.members || [])
			.map((m) => m.user?.name || [m.user?.firstName, m.user?.lastName].filter(Boolean).join(' '))
			.filter(Boolean)
			.join(', ');
	}

	hours(task: ITask): string {
		return task.estimate ? `${String(Math.round((task.estimate / 3600) * 10) / 10).replace('.', ',')} h` : '';
	}

	key(task: ITask): string {
		return (task as any).taskNumber || (task.prefix && task.number ? `${task.prefix}-${task.number}` : '');
	}
}
