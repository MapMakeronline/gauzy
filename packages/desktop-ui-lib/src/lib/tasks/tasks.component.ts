import { Component, EventEmitter, Input, OnInit, Output, ChangeDetectionStrategy } from '@angular/core';
import { FormControl, UntypedFormGroup, Validators, FormsModule, ReactiveFormsModule } from '@angular/forms';
import {
	ID,
	IEmployee,
	IOrganizationSprint,
	ITaskCreateInput,
	ITaskPriority,
	ITaskStatus,
	IUserOrganization,
	OrganizationSprintStatusEnum,
	TaskPriorityEnum,
	TaskStatusEnum
} from '@gauzy/contracts';
import { NbDialogRef, NbCardModule, NbInputModule, NbDatepickerModule, NbButtonModule, NbIconModule } from '@nebular/theme';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import * as moment from 'moment';
import { distinctUntilChanged, startWith, switchMap } from 'rxjs';
import { Store } from '../services';
import { ProjectSelectorService } from '../shared/features/project-selector/+state/project-selector.service';
import { TimeTrackerService } from '../time-tracker/time-tracker.service';
import { ProjectSelectorComponent } from '../shared/features/project-selector/project-selector.component';
import { NgSelectComponent, NgOptionTemplateDirective, NgLabelTemplateDirective } from '@ng-select/ng-select';
import { TaskBadgeViewComponent } from '../time-tracker/task-render/task-badge-view/task-badge-view.component';
import { RichTextEditorModule } from '@gauzy/ui-core/shared';
import { SpinnerButtonDirective } from '../directives/spinner-button.directive';

/**
 * The "Add task" dialog of the timer: title, project and its sprint, status, priority, due date, estimate and
 * description. The task is the current employee's.
 */
@UntilDestroy({ checkProperties: true })
@Component({
	selector: 'ngx-tasks',
	templateUrl: './tasks.component.html',
	styleUrls: ['./tasks.component.scss'],
	changeDetection: ChangeDetectionStrategy.Eager,
	imports: [
		NbCardModule,
		FormsModule,
		ReactiveFormsModule,
		ProjectSelectorComponent,
		NgSelectComponent,
		NgOptionTemplateDirective,
		TaskBadgeViewComponent,
		NgLabelTemplateDirective,
		NbInputModule,
		NbDatepickerModule,
		RichTextEditorModule,
		NbButtonModule,
		SpinnerButtonDirective,
		NbIconModule,
		TranslatePipe
	]
})
export class TasksComponent implements OnInit {
	@Input() userData: IUserOrganization = this.store.user as any;
	@Input() employee: IEmployee = this.store.user.employee;
	@Output() isAddTask: EventEmitter<boolean> = new EventEmitter();
	@Output() newTaskCallback: EventEmitter<{
		isSuccess: boolean;
		message: string;
	}> = new EventEmitter();
	public isSaving = false;
	public isLoadingSprints = false;

	public form: UntypedFormGroup;
	public employees: IEmployee[] = [];
	public sprints: IOrganizationSprint[] = [];
	public taskStatuses: ITaskStatus[] = [];
	public taskPriorities: ITaskPriority[] = [];

	constructor(
		private readonly timeTrackerService: TimeTrackerService,
		private readonly translate: TranslateService,
		private readonly store: Store,
		private readonly _dialogRef: NbDialogRef<TasksComponent>,
		private readonly projectSelectorService: ProjectSelectorService
	) {}

	private async _employees(): Promise<void> {
		try {
			const { organizationId, user, tenantId } = this.store;
			const employeeId = user.employee.id;
			const employee = await this.timeTrackerService.getEmployees({ employeeId, organizationId, tenantId });
			this.employees = [employee];
		} catch (error) {
			console.error('[error]', 'while get employees::' + error.message);
		}
	}

	private async _priorities(): Promise<void> {
		try {
			this.taskPriorities = await this.timeTrackerService.taskPriorities();
		} catch (error) {
			console.error('[error]', 'while get priorities::' + error.message);
		}
	}

	/**
	 * The sprints of the chosen project, the active one chosen. A project without sprints, or sprints the employee
	 * may not read, leaves the task in the backlog.
	 */
	private async _sprints(projectId: ID): Promise<void> {
		this.isLoadingSprints = true;
		try {
			this.sprints = await this.timeTrackerService.getProjectSprints(projectId);
		} catch (error) {
			console.error('[error]', 'while get sprints::' + error.message);
			this.sprints = [];
		} finally {
			this.isLoadingSprints = false;
		}
		const active = this.sprints.filter(({ status }) => status === OrganizationSprintStatusEnum.ACTIVE);
		this.form.patchValue({ organizationSprintId: active.length === 1 ? active[0].id : null });
	}

	ngOnInit() {
		this.taskStatuses = this.store.statuses;

		this.form = new UntypedFormGroup({
			title: new FormControl(null, Validators.required),
			// GARD: a task is always a task of a project: the timer tracks a project and one of its tasks only.
			projectId: new FormControl(this.projectSelectorService.selectedId, Validators.required),
			organizationSprintId: new FormControl(null),
			taskStatus: new FormControl(this.taskStatuses?.[0] ?? null),
			taskPriority: new FormControl(null),
			dueDate: new FormControl(moment().add(1, 'day').utc().toDate()),
			estimateHours: new FormControl(null, [Validators.min(0)]),
			estimateMinutes: new FormControl(null, [Validators.min(0), Validators.max(59)]),
			description: new FormControl(null)
		});

		void Promise.allSettled([this._employees(), this._priorities()]);

		// The sprint list follows the project; the project list itself is the timer's, not reloaded from here.
		this.form
			.get('projectId')
			.valueChanges.pipe(
				startWith(this.form.get('projectId').value),
				distinctUntilChanged(),
				switchMap((projectId: ID) => this._sprints(projectId)),
				untilDestroyed(this)
			)
			.subscribe();
	}

	public close(res?: any): void {
		this._dialogRef.close(res);
	}

	public async save(): Promise<void> {
		if (this.form.invalid) return;
		this.isSaving = true;
		const {
			title,
			projectId,
			organizationSprintId,
			taskStatus,
			taskPriority,
			dueDate,
			estimateHours,
			estimateMinutes,
			description
		} = this.form.value;
		const { user, organizationId, tenantId } = this.store;
		const estimate = (Number(estimateHours) || 0) * 3600 + (Number(estimateMinutes) || 0) * 60;

		const input: Partial<ITaskCreateInput> = {
			title,
			description,
			dueDate,
			estimate: estimate || null,
			projectId: projectId || null,
			organizationSprintId: projectId ? organizationSprintId || null : null,
			status: (taskStatus?.name as TaskStatusEnum) ?? TaskStatusEnum.OPEN,
			taskStatusId: taskStatus?.id ?? null,
			priority: (taskPriority?.name as TaskPriorityEnum) ?? null,
			taskPriorityId: taskPriority?.id ?? null,
			members: [...this.employees],
			organizationId,
			tenantId
		};

		try {
			await this.timeTrackerService.saveNewTask(user, input);
			this.close({
				isSuccess: true,
				message: this.translate.instant('TOASTR.MESSAGE.CREATED')
			});
		} catch (error) {
			console.log(error);
			this.close({
				isSuccess: false,
				message: error.message
			});
		}

		this.isSaving = false;
	}
}
