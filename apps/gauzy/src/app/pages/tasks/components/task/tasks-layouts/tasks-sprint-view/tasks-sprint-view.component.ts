import { Component, OnInit, Input, Output, EventEmitter, type SimpleChanges, OnChanges, ChangeDetectionStrategy } from '@angular/core';
import {
	ITask,
	IOrganizationSprint,
	IOrganizationProject,
	IOrganization,
	OrganizationSprintRollOverTarget,
	OrganizationSprintStatusEnum
} from '@gauzy/contracts';
import { firstValueFrom, Observable } from 'rxjs';
import { map, tap, filter } from 'rxjs/operators';
import { CdkDragDrop, moveItemInArray, transferArrayItem } from '@angular/cdk/drag-drop';
import { NbDialogService } from '@nebular/theme';
import { TranslateService } from '@ngx-translate/core';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { SprintService, SprintStoreService, Store, TasksStoreService, ToastrService } from '@gauzy/ui-core/core';
import { GauzyEditableGridComponent } from '@gauzy/ui-core/shared';
import { CompleteSprintDialogComponent } from './complete-sprint-dialog/complete-sprint-dialog.component';

@UntilDestroy({ checkProperties: true })
@Component({
	selector: 'ga-tasks-sprint-view',
	templateUrl: './tasks-sprint-view.component.html',
	styleUrls: ['./tasks-sprint-view.component.scss'],
	changeDetection: ChangeDetectionStrategy.Eager,
	standalone: false
})
export class TasksSprintViewComponent extends GauzyEditableGridComponent<ITask> implements OnInit, OnChanges {
	sprints: IOrganizationSprint[] = [];
	backlogTasks: ITask[] = [];

	@Input() tasks: ITask[] = [];
	@Input() project: IOrganizationProject;

	@Output() createTaskEvent: EventEmitter<any> = new EventEmitter();
	@Output() editTaskEvent: EventEmitter<any> = new EventEmitter();
	@Output() deleteTaskEvent: EventEmitter<any> = new EventEmitter();
	@Output() selectedTaskEvent: EventEmitter<any> = new EventEmitter();

	sprints$: Observable<IOrganizationSprint[]> = this.store$.sprints$.pipe(
		map((sprints: IOrganizationSprint[]): IOrganizationSprint[] =>
			sprints.filter((sprint: IOrganizationSprint) => sprint.projectId === this.project.id)
		),
		tap((sprints: IOrganizationSprint[]) => {
			this.sprintIds = [...sprints.map((sprint: IOrganizationSprint) => sprint.id), 'backlog'];
		})
	);

	sprintIds: string[] = [];
	sprintActions: { title: string }[] = [];
	organizationId: string;
	selectedTask: ITask;
	isSelected: boolean = false;
	@Input() sync: boolean = false;

	constructor(
		translateService: TranslateService,
		dialogService: NbDialogService,
		private readonly store$: SprintStoreService,
		private readonly taskStore: TasksStoreService,
		private readonly storeService: Store,
		private readonly sprintService: SprintService,
		private readonly toastrService: ToastrService,
		private readonly nbDialogService: NbDialogService
	) {
		super(translateService, dialogService);
	}

	/** Completed sprints are hidden until asked for, as behind Hubstaff's "Completed sprints" switch. */
	showCompleted = false;

	/** Whether a sprint is completed: by status, or by `isActive` off as the old button left it. */
	isCompleted(sprint: IOrganizationSprint): boolean {
		return sprint.status === OrganizationSprintStatusEnum.COMPLETED || sprint.isActive === false;
	}

	/** The sprints on screen: open ones always, completed ones only when asked for. */
	get shownSprints(): IOrganizationSprint[] {
		return this.showCompleted ? this.sprints : this.sprints.filter((sprint) => !this.isCompleted(sprint));
	}

	get completedCount(): number {
		return this.sprints.filter((sprint) => this.isCompleted(sprint)).length;
	}

	/** Whose tasks are shown, as Hubstaff's Me / All / Members switch: mine, everyone's, or the others'. */
	whose: 'all' | 'me' | 'others' = 'all';
	/** Words a shown task's title or number must contain. */
	search = '';

	/** Filtering hides tasks, so the lists are no longer what is dragged: dragging waits until it is off. */
	get isFiltering(): boolean {
		return this.whose !== 'all' || !!this.search.trim();
	}

	private get myEmployeeId(): string | undefined {
		const user = this.storeService.user;
		return user?.employee?.id || user?.employeeId;
	}

	/** Whether a task is shown under the current switch and search. */
	isShown(task: ITask): boolean {
		if (this.whose !== 'all') {
			const me = this.myEmployeeId;
			const people = [...(task.members || []), ...(((task as any).employees as { id: string }[]) || [])];
			const mine = !!me && people.some((person) => person?.id === me);
			if (this.whose === 'me' ? !mine : mine) return false;
		}
		const words = this.search.trim().toLowerCase();
		if (words) {
			const text = `${(task as any).taskNumber || ''} ${task.number ?? ''} ${task.title || ''}`.toLowerCase();
			if (!words.split(/\s+/).every((word) => text.includes(word))) return false;
		}
		return true;
	}

	/** The tasks of a list that are shown. */
	shown(tasks: ITask[] = []): ITask[] {
		return this.isFiltering ? tasks.filter((task) => this.isShown(task)) : tasks;
	}

	/** The sum of the estimates of a list's tasks, in hours rounded to a tenth; Hubstaff adds them up too. */
	estimateHours(tasks: ITask[] = []): number {
		const seconds = tasks.reduce((sum, task) => sum + (Number(task.estimate) || 0), 0);
		return Math.round((seconds / 3600) * 10) / 10;
	}

	ngOnInit(): void {
		this.backlogTasks = this.tasks;
		this.sprintActions = [
			{ title: this.getTranslation('TASKS_PAGE.EDIT_SPRINT') },
			{ title: this.getTranslation('TASKS_PAGE.DELETE_SPRINT') }
		];
	}

	initOrganization(project: IOrganizationProject) {
		this.storeService.selectedOrganization$
			.pipe(
				filter((organization) => !!organization),
				tap((organization: IOrganization) => {
					const { tenantId } = this.storeService.user;
					const { id: organizationId } = organization;
					this.organizationId = organizationId;
					this.store$.fetchSprints({
						organizationId,
						projectId: project.id,
						tenantId
					});
				}),
				untilDestroyed(this)
			)
			.subscribe();
	}

	reduceTasks(tasks: ITask[]): void {
		this.sprints$.pipe(untilDestroyed(this)).subscribe((availableSprints: IOrganizationSprint[]) => {
			const sprints = availableSprints.reduce(
				(acc: { [key: string]: IOrganizationSprint }, sprint: IOrganizationSprint) => {
					acc[sprint.id] = {
						...sprint,
						tasks: sprint.tasks || []
					};
					return acc;
				},
				{}
			);
			this.sprints = Object.values(sprints);

			const backlog = [];
			tasks.forEach((task) => {
				if (!task.organizationSprint) {
					backlog.push(task);
				}
			});
			this.backlogTasks = backlog;
		});
	}

	ngOnChanges(changes: SimpleChanges): void {
		if (changes.tasks) {
			this.reduceTasks(changes.tasks.currentValue);
		}

		if (changes.project) {
			this.initOrganization(changes.project.currentValue);
		}
	}

	createTask(): void {
		this.createTaskEvent.emit();
	}

	editTask(selectedItem: ITask): void {
		this.selectedTaskEvent.emit(this.selectedItem || selectedItem);
	}

	deleteTask(selectedItem: ITask): void {
		this.deleteTaskEvent.emit(selectedItem);
	}

	toggleItemSelection(task: ITask) {
		this.isSelected = this.isSelected && task === this.selectedTask ? !this.isSelected : true;
		this.selectedTask = task === this.selectedTask ? null : task;
		this.selectedTaskEvent.emit({
			data: task,
			isSelected: this.isSelected
		});
	}

	drop(event: CdkDragDrop<string[]>) {
		if (event.previousContainer === event.container) {
			moveItemInArray(event.container.data, event.previousIndex, event.currentIndex);
		} else {
			this.taskStore
				.editTask({
					id: event.item.data.id,
					title: event.item.data.title,
					organizationSprint: this.sprints.find((sprint) => sprint.id === event.container.id) || null
				})
				.pipe(untilDestroyed(this))
				.subscribe();
			transferArrayItem(
				event.previousContainer.data,
				event.container.data,
				event.previousIndex,
				event.currentIndex
			);
		}
	}

	taskAction(evt: { action: string; task: ITask }): void {
		switch (evt.action) {
			case 'EDIT_TASK':
				this.editTask(evt.task);
				break;

			case 'DELETE_TASK':
				this.deleteTask(evt.task);
				break;
		}
	}

	changeTaskStatus({ id, taskStatus, status, title }: Partial<ITask>): void {
		this.taskStore
			.editTask({
				id,
				status,
				title,
				organizationId: this.organizationId,
				taskStatus
			})
			.pipe(untilDestroyed(this))
			.subscribe();
	}

	/**
	 * Completes a sprint after asking where its unfinished tasks go (the next sprint by default, or the
	 * backlog), then reads the sprints again and puts tasks sent to the backlog there.
	 */
	async completeSprint(sprint: IOrganizationSprint, evt: any): Promise<void> {
		this.preventExpand(evt);
		const dialog = this.nbDialogService.open(CompleteSprintDialogComponent, { context: { sprint } });
		const moveTo = await firstValueFrom<OrganizationSprintRollOverTarget | undefined>(dialog.onClose);
		if (!moveTo) return;

		try {
			const { tenantId } = this.storeService.user;
			const result = await this.sprintService.completeSprint(sprint.id, {
				organizationId: this.organizationId,
				tenantId,
				moveTo
			});
			if (!result.toSprint && result.movedTaskIds.length) {
				const moved = new Set(result.movedTaskIds);
				const sent = (sprint.tasks || []).filter((task) => moved.has(task.id));
				this.backlogTasks = [
					...this.backlogTasks,
					...sent.map((task) => ({ ...task, organizationSprint: null, organizationSprintId: null }))
				];
			}
			this.store$.fetchSprints({ organizationId: this.organizationId, projectId: this.project.id, tenantId });
			this.toastrService.success(
				result.toSprint
					? this.getTranslation('TASKS_PAGE.COMPLETE_SPRINT_DIALOG.DONE_MOVED', {
							count: result.movedTaskIds.length,
							name: result.toSprint.name
					  })
					: this.getTranslation('TASKS_PAGE.COMPLETE_SPRINT_DIALOG.DONE_BACKLOG', {
							count: result.movedTaskIds.length
					  })
			);
		} catch (error) {
			this.toastrService.danger(error);
		}
	}

	trackByFn(task: ITask): string | null {
		return task.id ? task.id : null;
	}

	private preventExpand(evt: any): void {
		evt.stopPropagation();
		evt.preventDefault();
	}
}
