import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, inject, OnInit } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import {
	NbButtonModule,
	NbCardModule,
	NbDialogService,
	NbIconModule,
	NbProgressBarModule,
	NbSpinnerModule,
	NbTooltipModule
} from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { combineLatest, firstValueFrom } from 'rxjs';
import { distinctUntilChanged, filter, map } from 'rxjs/operators';
import * as moment from 'moment-timezone';
import { ID, IOrganization, IOrganizationProject, ITask, ITaskEpicSummary, PermissionsEnum, TaskStatusEnum, TaskTypeEnum } from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { Store, TasksService, ToastrService } from '@gauzy/ui-core/core';
import { AddTaskDialogComponent } from '@gauzy/ui-core/shared';

/** An epic as the page draws it. */
export interface IEpicRow extends ITaskEpicSummary {
	key: string;
	project: string;
	owners: string;
	due: string;
	estimateHours: number;
	overdue: boolean;
}

/** The key the lists show (`API-42`), else `#42`. */
export function epicKeyOf(task: Partial<ITask> & { taskNumber?: string; prefix?: string }): string {
	if (task.taskNumber) return task.taskNumber;
	if (typeof task.number !== 'number') return '';
	return task.prefix ? `${task.prefix}-${task.number}` : `#${task.number}`;
}

/** The row the page draws for an epic summary. */
export function toEpicRow(summary: ITaskEpicSummary, now = moment()): IEpicRow {
	const { epic } = summary;
	const owners = (epic.members || [])
		.map((member) => member?.user?.name || [member?.user?.firstName, member?.user?.lastName].filter(Boolean).join(' '))
		.filter(Boolean)
		.join(', ');
	const due = epic.dueDate ? moment(epic.dueDate) : null;
	return {
		...summary,
		key: epicKeyOf(epic as any),
		project: epic.project?.name || '',
		owners,
		due: due ? due.format('L') : '',
		estimateHours: Math.round((summary.estimate / 3600) * 10) / 10,
		overdue: !!due && summary.open > 0 && due.isBefore(now, 'day')
	};
}

/**
 * The organization's epics (Tasks → Epics), kept to the selected project, as Hubstaff Tasks' Epics page: each
 * with a progress bar of its finished tasks, the open count, the sum of estimates, owners and due date.
 * An epic is a task of the Epic type; its tasks are the tasks whose parent it is.
 */
@Component({
	selector: 'ga-task-epics-page',
	standalone: true,
	imports: [
		CommonModule,
		RouterModule,
		NbButtonModule,
		NbCardModule,
		NbIconModule,
		NbProgressBarModule,
		NbSpinnerModule,
		NbTooltipModule,
		TranslatePipe
	],
	templateUrl: './task-epics-page.component.html',
	styleUrls: ['./task-epics-page.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class TaskEpicsPageComponent implements OnInit {
	private readonly _http = inject(HttpClient);
	private readonly _store = inject(Store);
	private readonly _tasksService = inject(TasksService);
	private readonly _toastr = inject(ToastrService);
	private readonly _dialog = inject(NbDialogService);
	private readonly _cdr = inject(ChangeDetectorRef);
	private readonly _destroyRef = inject(DestroyRef);

	rows: IEpicRow[] = [];
	loading = false;
	private organization: IOrganization | null = null;
	private project: IOrganizationProject | null = null;
	private projectId: ID | null = null;
	private sequence = 0;

	get canAdd(): boolean {
		return this._store.hasAnyPermission(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_ADD);
	}

	ngOnInit(): void {
		combineLatest([
			this._store.selectedOrganization$.pipe(filter((organization) => !!organization)),
			this._store.selectedProject$.pipe(
				map((project: IOrganizationProject) => (project?.id ? project : null)),
				distinctUntilChanged((a, b) => a?.id === b?.id)
			)
		])
			.pipe(takeUntilDestroyed(this._destroyRef))
			.subscribe(([organization, project]) => {
				this.organization = organization;
				this.project = project;
				this.projectId = project?.id || null;
				void this.load();
			});
	}

	async load(): Promise<void> {
		if (!this.organization) return;
		const sequence = ++this.sequence;
		this.loading = true;
		this._cdr.markForCheck();
		try {
			const { id: organizationId, tenantId } = this.organization;
			const summaries = await firstValueFrom(
				this._http.get<ITaskEpicSummary[]>(`${API_PREFIX}/tasks/epics`, {
					params: toParams({ organizationId, tenantId, ...(this.projectId ? { projectId: this.projectId } : {}) })
				})
			);
			if (sequence !== this.sequence) return;
			this.rows = (summaries || []).map((summary) => toEpicRow(summary));
		} catch (error) {
			if (sequence === this.sequence) this._toastr.danger(error);
		} finally {
			if (sequence === this.sequence) {
				this.loading = false;
				this._cdr.markForCheck();
			}
		}
	}

	/** Adds an epic through the task dialog: a task of the Epic type in the selected project. */
	async addEpic(): Promise<void> {
		if (!this.organization) return;
		const dialog = this._dialog.open(AddTaskDialogComponent, {
			// No id: the dialog takes it as a new task, prefilled with the type and the selected project.
			context: { selectedTask: { issueType: TaskTypeEnum.EPIC, project: this.project, status: TaskStatusEnum.OPEN } as ITask }
		});
		const data = await firstValueFrom<any>(dialog.onClose);
		if (!data) return;
		const { estimateDays, estimateHours, estimateMinutes } = data;
		const estimate = (estimateDays || 0) * 86400 + (estimateHours || 0) * 3600 + (estimateMinutes || 0) * 60;
		try {
			await firstValueFrom(
				this._tasksService.createTask({
					...data,
					issueType: TaskTypeEnum.EPIC,
					estimate: estimate || null,
					organizationId: this.organization.id,
					tenantId: this.organization.tenantId
				})
			);
			await this.load();
		} catch {
			// The service has shown the error.
		}
	}

	trackById(_index: number, row: IEpicRow): ID {
		return row.epic.id;
	}

	/** Nebular's progress bar colour for a share of finished tasks. */
	statusOf(row: IEpicRow): string {
		if (row.total && row.done === row.total) return 'success';
		return row.overdue ? 'danger' : 'primary';
	}
}
