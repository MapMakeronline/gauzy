import { ChangeDetectionStrategy, ChangeDetectorRef, Component, EventEmitter, Input, OnChanges, Output, type SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { HttpClient } from '@angular/common/http';
import { NbButtonModule, NbIconModule } from '@nebular/theme';
import { firstValueFrom } from 'rxjs';
import { ID, IOrganization, ITask, ITaskWorkflowButton } from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { ToastrService } from '@gauzy/ui-core/core';

/**
 * The workflow buttons of a task's status (Hubstaff Tasks' workflows): one click moves the task to the next status
 * and, when the button says so, hands it to its people. Nothing shows where none is set up for the status.
 */
@Component({
	selector: 'ga-task-workflow-buttons',
	standalone: true,
	imports: [CommonModule, NbButtonModule, NbIconModule],
	template: `
		@if (canEdit && buttons.length) {
			<div class="workflow" role="group">
				@for (button of buttons; track button.id) {
					<button nbButton size="small" status="primary" outline [disabled]="busy" (click)="apply(button)">
						<nb-icon icon="arrow-forward-outline"></nb-icon>{{ button.label }}
					</button>
				}
			</div>
		}
	`,
	styles: [
		`
			.workflow {
				display: flex;
				flex-wrap: wrap;
				gap: 0.5rem;
				margin-top: 0.5rem;
			}
		`
	],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class TaskWorkflowButtonsComponent implements OnChanges {
	private readonly _http = inject(HttpClient);
	private readonly _toastr = inject(ToastrService);
	private readonly _cdr = inject(ChangeDetectorRef);

	@Input() task: ITask | null = null;
	@Input() organization: IOrganization | null = null;
	@Input() canEdit = false;
	/** The task changed: the page reads it again. */
	@Output() readonly applied = new EventEmitter<ID>();

	buttons: ITaskWorkflowButton[] = [];
	busy = false;
	private sequence = 0;

	ngOnChanges(changes: SimpleChanges): void {
		if (changes['task'] || changes['organization'] || changes['canEdit']) void this.load();
	}

	private scope() {
		return { organizationId: this.organization?.id, tenantId: this.organization?.tenantId };
	}

	async load(): Promise<void> {
		const statusId = this.task?.taskStatusId;
		if (!this.canEdit || !this.organization || !statusId) {
			this.buttons = [];
			this._cdr.markForCheck();
			return;
		}
		const sequence = ++this.sequence;
		try {
			const buttons = await firstValueFrom(
				this._http.get<ITaskWorkflowButton[]>(`${API_PREFIX}/task-workflow-buttons`, {
					params: toParams({
						...this.scope(),
						fromStatusId: statusId,
						...(this.task.projectId ? { projectId: this.task.projectId } : {})
					})
				})
			);
			if (sequence !== this.sequence) return;
			// A project's own buttons and the organization's; another project's never.
			this.buttons = (buttons || []).filter((b) => !b.projectId || b.projectId === this.task?.projectId);
		} catch {
			if (sequence === this.sequence) this.buttons = [];
		}
		this._cdr.markForCheck();
	}

	async apply(button: ITaskWorkflowButton): Promise<void> {
		if (!this.task?.id || this.busy) return;
		this.busy = true;
		this._cdr.markForCheck();
		try {
			await firstValueFrom(
				this._http.post<ITask>(`${API_PREFIX}/task-workflow-buttons/${button.id}/apply`, {
					...this.scope(),
					taskId: this.task.id
				})
			);
			this.applied.emit(this.task.id as ID);
		} catch (error) {
			this._toastr.danger(error);
		} finally {
			this.busy = false;
			this._cdr.markForCheck();
		}
	}
}
