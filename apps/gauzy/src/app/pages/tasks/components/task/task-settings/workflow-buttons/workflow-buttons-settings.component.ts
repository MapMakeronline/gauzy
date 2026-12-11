import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, type SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { NbButtonModule, NbCardModule, NbCheckboxModule, NbIconModule, NbInputModule, NbTooltipModule } from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { ID, IEmployee, IOrganization, IOrganizationProject, ITaskStatus, ITaskWorkflowButton } from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { EmployeesService, Store, ToastrService } from '@gauzy/ui-core/core';
import { EmployeeMultiSelectModule } from '@gauzy/ui-core/shared';

/** A button as the settings form edits it (a new one has no id yet). */
export interface IButtonDraft {
	id?: ID;
	fromStatusId: ID | '';
	label: string;
	toStatusId: ID | '';
	assigneeIds: ID[];
	replaceAssignees: boolean;
}

/** Whether a draft can be saved: a label, and two different statuses. */
export function isComplete(draft: IButtonDraft): boolean {
	return !!draft.label.trim() && !!draft.fromStatusId && !!draft.toStatusId && draft.fromStatusId !== draft.toStatusId;
}

/**
 * A project's workflow buttons, in its task settings: for each status, the buttons a task in it shows, where each
 * moves it, and to whom it hands it.
 */
@Component({
	selector: 'ga-workflow-buttons-settings',
	standalone: true,
	imports: [CommonModule, FormsModule, NbButtonModule, NbCardModule, NbCheckboxModule, NbIconModule, NbInputModule, NbTooltipModule, TranslatePipe, EmployeeMultiSelectModule],
	templateUrl: './workflow-buttons-settings.component.html',
	styleUrls: ['./workflow-buttons-settings.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class WorkflowButtonsSettingsComponent implements OnChanges {
	private readonly _http = inject(HttpClient);
	private readonly _store = inject(Store);
	private readonly _employees = inject(EmployeesService);
	private readonly _toastr = inject(ToastrService);
	private readonly _cdr = inject(ChangeDetectorRef);

	@Input() project: IOrganizationProject | null = null;

	statuses: ITaskStatus[] = [];
	employees: IEmployee[] = [];
	drafts: IButtonDraft[] = [];
	saving = false;

	private get organization(): IOrganization | null {
		return this._store.selectedOrganization;
	}

	private scope() {
		return { organizationId: this.organization?.id, tenantId: this.organization?.tenantId };
	}

	ngOnChanges(changes: SimpleChanges): void {
		if (changes['project']) void this.load();
	}

	async load(): Promise<void> {
		if (!this.project?.id || !this.organization) return;
		const scope = this.scope();
		const [statuses, employees, buttons] = await Promise.all([
			firstValueFrom(
				this._http.get<{ items: ITaskStatus[] }>(`${API_PREFIX}/task-statuses`, {
					params: toParams({ ...scope, projectId: this.project.id })
				})
			).catch(() => ({ items: [] })),
			firstValueFrom(this._employees.getAll(['user'], scope)).catch(() => ({ items: [] })),
			firstValueFrom(
				this._http.get<ITaskWorkflowButton[]>(`${API_PREFIX}/task-workflow-buttons`, {
					params: toParams({ ...scope, projectId: this.project.id })
				})
			).catch(() => [])
		]);
		this.statuses = statuses?.items || [];
		this.employees = employees?.items || [];
		this.drafts = (buttons || [])
			.filter((b) => b.projectId === this.project.id)
			.map(({ id, fromStatusId, label, toStatusId, assigneeIds, replaceAssignees }) => ({
				id,
				fromStatusId,
				label,
				toStatusId,
				assigneeIds,
				replaceAssignees
			}));
		this._cdr.markForCheck();
	}

	add(): void {
		this.drafts = [...this.drafts, { fromStatusId: '', label: '', toStatusId: '', assigneeIds: [], replaceAssignees: true }];
	}

	async save(draft: IButtonDraft): Promise<void> {
		if (!isComplete(draft) || this.saving) return;
		this.saving = true;
		this._cdr.markForCheck();
		const body = { ...this.scope(), projectId: this.project.id, ...draft, id: undefined, position: this.drafts.indexOf(draft) };
		try {
			const saved = await firstValueFrom(
				draft.id
					? this._http.put<ITaskWorkflowButton>(`${API_PREFIX}/task-workflow-buttons/${draft.id}`, body)
					: this._http.post<ITaskWorkflowButton>(`${API_PREFIX}/task-workflow-buttons`, body)
			);
			draft.id = saved.id;
			this._toastr.success('TASKS_PAGE.WORKFLOW.SAVED');
		} catch (error) {
			this._toastr.danger(error);
		} finally {
			this.saving = false;
			this._cdr.markForCheck();
		}
	}

	async remove(draft: IButtonDraft): Promise<void> {
		if (draft.id) {
			try {
				await firstValueFrom(
					this._http.delete(`${API_PREFIX}/task-workflow-buttons/${draft.id}`, { params: toParams(this.scope()) })
				);
			} catch (error) {
				this._toastr.danger(error);
				return;
			}
		}
		this.drafts = this.drafts.filter((d) => d !== draft);
		this._cdr.markForCheck();
	}

	readonly isComplete = isComplete;
}
