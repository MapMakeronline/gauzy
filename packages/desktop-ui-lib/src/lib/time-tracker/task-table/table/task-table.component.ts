import { HttpClient } from '@angular/common/http';
import { AfterViewInit, ChangeDetectionStrategy, ChangeDetectorRef, Component, OnDestroy, OnInit, ViewChild } from '@angular/core';
import { ITask, ITaskStatus, ITaskUpdateInput, TaskStatusEnum } from '@gauzy/contracts';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { TranslateService, TranslatePipe } from '@ngx-translate/core';
import { Angular2SmartTableComponent, Cell, Angular2SmartTableModule } from 'angular2-smart-table';
import {
	combineLatest,
	concatMap,
	distinctUntilChanged,
	firstValueFrom,
	map,
	Observable,
	Subscription,
	tap
} from 'rxjs';
import { TaskTableStore } from '../+state/task-table.store';
import { TimeTrackerQuery } from '../../+state/time-tracker.query';
import { IgnitionState, TimeTrackerStore } from '../../+state/time-tracker.store';
import { TimerStartRequestService } from '../../+state/timer-start-request.service';
import { AlertComponent } from '../../../dialogs/alert/alert.component';
import { closeTaskDetails } from '../../task-render/task-detail/open-task-details';
import {
	ITimeTrackerFormState,
	TimeTrackerFormService
} from '../../../shared/features/time-tracker-form/time-tracker-form.service';
import { API_PREFIX } from '../../../constants';
import { ElectronService } from '../../../electron/services';
import { LanguageElectronService } from '../../../language/language-electron.service';
import { Store, TaskCacheService, ToastrNotificationService } from '../../../services';
import { ProjectSelectorService } from '../../../shared/features/project-selector/+state/project-selector.service';
import { SelectorElectronService } from '../../../shared/services/selector-electron.service';
import { TaskSelectorService } from '../../../shared/features/task-selector/+state/task-selector.service';
import { TeamSelectorService } from '../../../shared/features/team-selector/+state/team-selector.service';
import { CachedServerDataSource } from '../../../utils/smart-table/cached-server.data-source';
import { FilteredServerDataSource } from '../../../utils/smart-table/filtered-server.data-source';
import { TaskDurationComponent, TaskProgressComponent } from '../../task-render';
import { TaskRenderCellComponent } from '../../task-render/task-render-cell/task-render-cell.component';
import { TaskStatusComponent } from '../../task-render/task-status/task-status.component';
import { TaskSprintComponent } from '../../task-render/task-sprint/task-sprint.component';
import { TimeTrackerService } from '../../time-tracker.service';
import { ActionButtonStore } from '../action-button/+state/action-button.store';
import { SearchTermQuery } from '../search/+state/search-term.query';
import { SearchTermStore } from '../search/+state/search-term.store';
import { NbCardModule, NbDialogService, NbSpinnerModule } from '@nebular/theme';
import { SearchComponent } from '../search/search.component';
import { ActionButtonComponent } from '../action-button/action-button.component';
import { PaginationComponent } from '../../pagination/pagination.component';
import { NoDataMessageComponent } from '../../no-data-message/no-data-message.component';
import { AsyncPipe } from '@angular/common';
import { withoutClosedTasks } from '../../open-tasks';
import { sortedByStatus } from '../../task-status-order';
import { sortedByColumns, unionOfTasks } from '../../task-union';

@UntilDestroy({ checkProperties: true })
@Component({
    selector: 'ngx-task-table',
    templateUrl: './task-table.component.html',
    styleUrls: ['./task-table.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NbCardModule, SearchComponent, ActionButtonComponent, NbSpinnerModule, Angular2SmartTableModule, PaginationComponent, NoDataMessageComponent, AsyncPipe, TranslatePipe]
})
export class TaskTableComponent implements OnInit, AfterViewInit, OnDestroy {
	private _smartTable: Angular2SmartTableComponent;
	public smartTableSource: CachedServerDataSource;
	public smartTableSettings: any;
	public loading$!: Observable<boolean>;
	/** The rows of the current source, watched to show them and the timer's task (ended on the next source). */
	private sourceChanged?: Subscription;

	@ViewChild('smartTable')
	public set smartTable(content: Angular2SmartTableComponent) {
		if (content) {
			this._smartTable = content;
		}
	}
	public get smartTable(): Angular2SmartTableComponent {
		return this._smartTable;
	}

	constructor(
		private readonly translateService: TranslateService,
		private readonly timeTrackerService: TimeTrackerService,
		private readonly toastrNotifier: ToastrNotificationService,
		private readonly languageElectronService: LanguageElectronService,
		private readonly electronService: ElectronService,
		private readonly taskSelectorService: TaskSelectorService,
		private readonly taskTableStore: TaskTableStore,
		private readonly httpClient: HttpClient,
		private readonly teamSelectorService: TeamSelectorService,
		private readonly projectSelectorService: ProjectSelectorService,
		private readonly actionButtonStore: ActionButtonStore,
		private readonly searchTermQuery: SearchTermQuery,
		private readonly searchTermStore: SearchTermStore,
		private readonly taskCacheService: TaskCacheService,
		private readonly store: Store,
		private readonly timeTrackerQuery: TimeTrackerQuery,
		private readonly timeTrackerStore: TimeTrackerStore,
		private readonly timeTrackerFormService: TimeTrackerFormService,
		private readonly timerStartRequest: TimerStartRequestService,
		private readonly dialogService: NbDialogService,
		private readonly changeDetector: ChangeDetectorRef,
		private readonly selectorElectronService: SelectorElectronService
	) { }

	ngOnDestroy(): void {
		this.sourceChanged?.unsubscribe();
	}
	ngOnInit(): void {
		combineLatest([
			this.teamSelectorService.selected$,
			this.projectSelectorService.selected$,
			this.searchTermQuery.value$,
			// GARD: the rows are the employee's in an organization. After a switch to another organization the table
			// went on saying "no tasks" until the tab was changed: the switch clears a project and a team, and when
			// none was chosen nothing above changed, so the rows were never read for the new employee (the employee
			// is another one in every organization, and the store has the new organization before the new user).
			this.store.user$.pipe(
				map((user) => user?.employee?.id ?? null),
				distinctUntilChanged()
			)
		])
			.pipe(
				tap(() => this.setSmartTableSource()),
				untilDestroyed(this)
			)
			.subscribe();
		// The row of the timer's task follows the timer (a restart on another task, the change dialog).
		this.taskSelectorService.selected$
			.pipe(
				tap(() => this.reselectTimerTask()),
				untilDestroyed(this)
			)
			.subscribe();
		this.loadSmartTableSettings();
		this.setSmartTableSource();
	}

	ngAfterViewInit(): void {
		this.languageElectronService.onLanguageChange(() => {
			this.loadSmartTableSettings();
		});
	}

	public refreshTimer(): void {
		this.electronService.ipcRenderer.send('refresh-timer');
	}

	/**
	 * A click on a task. With the timer stopped, the task (and its project) becomes the timer's and the user is
	 * offered to start working on it. With the timer running, another task is offered as a switch: confirmed,
	 * the timer restarts on it as from the change dialog (the running time log ends, a new one starts), so the
	 * timer's task is never changed under a running time log.
	 */
	public async handleRowSelection(selectionEvent): Promise<void> {
		const { state } = this.timeTrackerQuery.ignition;
		const isStopped = state === IgnitionState.STOPPED;
		const task: ITask = selectionEvent?.data;

		if (this.isNoRowSelected(selectionEvent) || !task) {
			// Unselecting a row clears the choice only while nothing is tracked.
			if (isStopped) {
				this.clearSelectedTaskAndRefresh();
			} else {
				this.handleRowAutoSelection();
			}
			return;
		}

		if (!isStopped) {
			if (!this.isSwitchable(state) || !this.isDifferentTask(task.id)) {
				this.reselectTimerTask();
				return;
			}
			const switchTo = await this.confirm('TIMER_TRACKER.TASK_TABLE.SWITCH', task);
			if (switchTo) {
				// GARD: the details opened by the same click (on the task's name) do not stay over the timer.
				closeTaskDetails();
			}
			if (switchTo && this.isSwitchable(this.timeTrackerQuery.ignition.state)) {
				this.makeSelectable(task);
				this.timeTrackerStore.ignition({
					state: IgnitionState.RESTARTING,
					data: { ...this.timeTrackerFormService.getState(), ...this.selectionOf(task) }
				});
			} else {
				this.reselectTimerTask();
			}
			return;
		}

		this.makeSelectable(task);
		this.choose(task);
		this.handleTimerTaskSelected(task);
		if (await this.confirm('TIMER_TRACKER.TASK_TABLE.START', task)) {
			closeTaskDetails();
			this.timerStartRequest.request();
		}
	}

	/**
	 * GARD: a task was added with the "Add task" dialog. The table reads its rows again, and with the timer stopped
	 * the new task (with its project) becomes the timer's, as a task added from a list of Gauzy does. A running
	 * timer keeps its task: the new one is only listed.
	 *
	 * The table used to keep the rows it had: its rows are read when the project, the team or the search changes,
	 * and nothing else asked for them again, so the new task showed up only after the program was started again.
	 * (`refresh-timer`, sent after the dialog, reloads the lists of the timer's fields, not the table.)
	 */
	public onTaskAdded(task?: ITask): void {
		if (task?.id) {
			this.makeSelectable(task);
			if (this.timeTrackerQuery.ignition.state === IgnitionState.STOPPED) {
				this.choose(task);
			}
		}
		this.setSmartTableSource();
	}

	/**
	 * Makes a task (and its project) the choice of the stopped timer, and saves the choice the way the timer's own
	 * fields do: `refresh-timer` puts the saved selection back over the form, so a choice made only in the form
	 * was lost on the next refresh.
	 */
	private choose(task: ITask): void {
		const selection = this.selectionOf(task);
		this.timeTrackerFormService.setState(selection);
		this.selectorElectronService.update({
			taskId: selection.taskId,
			...(selection.projectId && { projectId: selection.projectId }),
			...('clientId' in selection && { organizationContactId: selection.clientId })
		});
	}

	/** A running timer (not between states) can be moved to another task. */
	private isSwitchable(state: IgnitionState): boolean {
		return state === IgnitionState.STARTED || state === IgnitionState.RESTARTED;
	}

	/** The timer's choice for a task of the table: its project (and that project's client) with it. */
	private selectionOf(task: ITask): Partial<ITimeTrackerFormState> {
		const projectId = task.projectId ?? task.project?.id ?? null;
		return {
			taskId: task.id,
			projectId,
			...(projectId && task.project && { clientId: task.project.organizationContactId ?? null })
		};
	}

	/**
	 * Puts the task and its project in the timer's lists (without choosing them), so that choosing them by id
	 * finds them even when they are not on the pages loaded there.
	 */
	private makeSelectable(task: ITask): void {
		const keepTotal = (service: ProjectSelectorService | TaskSelectorService) =>
			service.selectorStore.getValue().total ?? 0;
		if (task.project?.id) {
			this.projectSelectorService.selectorStore.updateInfiniteList({
				data: [task.project],
				total: keepTotal(this.projectSelectorService)
			});
		}
		this.taskSelectorService.selectorStore.updateInfiniteList({
			data: [task],
			total: keepTotal(this.taskSelectorService)
		});
	}

	/** Shows the timer's task as the selected row again (a switch declined or not possible). */
	private reselectTimerTask(): void {
		this.clearItem();
		this.handleRowAutoSelection();
	}

	private async confirm(key: string, task: ITask): Promise<boolean> {
		const params = { title: task.title };
		const dialog = this.dialogService.open(AlertComponent, {
			context: {
				data: {
					title: this.translateService.instant(`${key}.TITLE`),
					message: this.translateService.instant(`${key}.MESSAGE`, params),
					confirmText: this.translateService.instant(`${key}.CONFIRM`),
					dismissText: this.translateService.instant('TIMER_TRACKER.TASK_TABLE.NOT_NOW'),
					status: 'primary'
				}
			},
			backdropClass: 'backdrop-blur'
		});
		return !!(await firstValueFrom(dialog.onClose));
	}

	private async handleTimerTaskSelected(task: Record<string, any>) {
		try {
			await this.electronService.ipcRenderer.invoke('TASK_SELECTED', {
				projectId: task.projectId ?? task.project?.id,
				taskId: task.id,
				organizationId: task.organizationId
			});
		} catch (error) {
			console.error('Failed to send TASK_SELECTED event:', error);
		}
	}

	private isDifferentTask(selectedTaskId: string): boolean {
		return this.taskSelectorService.selectedId !== selectedTaskId;
	}

	private clearSelectedTaskAndRefresh(): void {
		this.taskSelectorService.selected = null;
	}

	private isNoRowSelected({ isSelected }): boolean {
		this.actionButtonStore.update({ toggle: isSelected });
		return !isSelected;
	}

	private loadSmartTableSettings(): void {
		this.smartTableSettings = {
			columns: {
				title: {
					title: this.translateService.instant('TIMER_TRACKER.TASK'),
					type: 'custom',
					renderComponent: TaskRenderCellComponent,
					width: '34%',
					componentInitFunction: (instance: TaskRenderCellComponent, cell: Cell) => {
						instance.rowData = cell.getRow().getData();
					}
				},
				// GARD: the sprint of the task (empty for a task without one)
				organizationSprint: {
					title: this.translateService.instant('TIMER_TRACKER.SPRINT'),
					type: 'custom',
					renderComponent: TaskSprintComponent,
					componentInitFunction: (instance: TaskSprintComponent, cell: Cell) => {
						instance.rowData = cell.getRow().getData();
					}
				},
				duration: {
					title: this.translateService.instant('TIMESHEET.DURATION'),
					type: 'custom',
					isSortable: false,
					renderComponent: TaskDurationComponent,
					componentInitFunction: (instance: TaskDurationComponent, cell: Cell) => {
						instance.rowData = cell.getRow().getData();
					}
				},
				taskProgress: {
					title: this.translateService.instant('MENU.IMPORT_EXPORT.PROGRESS'),
					type: 'custom',
					isSortable: false,
					renderComponent: TaskProgressComponent,
					width: '192px',
					componentInitFunction: (instance: TaskProgressComponent, cell: Cell) => {
						instance.rowData = cell.getRow().getData();
						instance.updated.subscribe({
							next: async (estimate: number) => {
								const { tenantId, organizationId } = this.store;
								const id = instance.task.id;
								const title = instance.task.title;
								const status = instance.task.status;
								const taskUpdateInput: ITaskUpdateInput = {
									organizationId,
									tenantId,
									estimate,
									status,
									title
								};
								await this.timeTrackerService.updateTask(id, taskUpdateInput);
								this.toastrNotifier.success(this.translateService.instant('TOASTR.MESSAGE.UPDATED'));
								this.refreshTimer();
							},
							error: (err: any) => {
								console.warn(err);
							}
						});
					}
				},
				taskStatus: {
					title: this.translateService.instant('SM_TABLE.STATUS'),
					type: 'custom',
					renderComponent: TaskStatusComponent,
					componentInitFunction: (instance: TaskStatusComponent, cell: Cell) => {
						instance.rowData = cell.getRow().getData();
						instance.updated.subscribe({
							next: async (taskStatus: ITaskStatus) => {
								const { tenantId, organizationId } = this.store;
								const id = instance.task.id;
								const title = instance.task.title;
								const status = taskStatus.name as TaskStatusEnum;
								const taskUpdateInput: ITaskUpdateInput = {
									organizationId,
									tenantId,
									status,
									title,
									taskStatus
								};
								await this.timeTrackerService.updateTask(id, taskUpdateInput);
								this.toastrNotifier.success(this.translateService.instant('TOASTR.MESSAGE.UPDATED'));
								this.refreshTimer();
							},
							error: (err: any) => {
								console.warn(err);
							}
						});
					}
				}
			},
			hideSubHeader: true,
			actions: false,
			noDataMessage: this.translateService.instant('SM_TABLE.NO_DATA.TASK'),
			pager: {
				display: false,
				perPage: 10
			}
		};
	}

	private setSmartTableSource(): void {
		const { tenantId, organizationId, user } = this.store;
		const employeeId = user?.employee?.id;

		// Validate essential IDs
		if (!tenantId || !organizationId || !employeeId) {
			console.error('Missing essential data: tenantId, organizationId, or employeeId');
			return;
		}

		// Prepare request parameters for filtering
		const { selectedId: projectId } = this.projectSelectorService;
		const { selectedId: teamId } = this.teamSelectorService;
		const { value: searchTerm } = this.searchTermQuery;

		const listed = {
			tenantId,
			organizationId,
			...(projectId && { projectId }),
			...(searchTerm && {
				title: searchTerm
			})
		};
		// GARD: the tasks assigned to the employee and, with a team chosen, the tasks of the team as well. The two
		// used to be one filter (assigned to the employee AND of the team): a task of the employee in a project,
		// without a team, was left out, and the table said "no tasks" (see `unionOfTasks`).
		const requestFilters = { ...listed, members: { id: employeeId } };
		const ofTeam = teamId ? [{ ...listed, teams: [teamId] }] : [];

		// Initialize the smart table data source
		// GARD: done and cancelled tasks stay out of the table, and the pages are pages of what is left. The
		// closed tasks used to be taken out of each page of the server: a project with 4 open tasks out of 108
		// showed "no tasks" on pages "1-10 of 108".
		const source: FilteredServerDataSource = new FilteredServerDataSource(
			this.httpClient,
			{
				endPoint: `${API_PREFIX}/tasks/pagination`,
				relations: [
					'members',
					'members.user',
					'project',
					'tags',
					'teams',
					'teams.members',
					'teams.members.employee',
					'teams.members.employee.user',
					'organizationSprint',
					'taskStatus',
					'taskSize',
					'taskPriority'
				],
				join: {
					alias: 'task',
					leftJoin: {
						members: 'task.members',
						user: 'members.user'
					}
				},
				sortRelations: { taskStatus: 'order', organizationSprint: 'name' },
				sortOneWay: ['taskStatus'],
				where: requestFilters
			},
			this.taskCacheService,
			(tasks: ITask[]) => {
				// GARD: alphabetical by title until a column is clicked
				const open = withoutClosedTasks(tasks, this.store?.statuses);
				return sortedByStatus(sortedByColumns(open, source.getSort()), source.getSort());
			},
			ofTeam,
			unionOfTasks
		);

		// Register operator to handle task responses
		source.registerOperatorFunction(concatMap((res: ITask[]) => this.mergeTaskWithStatistics(res)));

		// Assign source to the component property; its loading state and its rows are watched from now on
		// (the table used to watch the first source only, so a later one never showed the timer's task).
		this.smartTableSource = source;
		// GARD: this component is checked on push, and neither a source set from a subscription nor the rows that
		// arrive for it later marked it: after another project or a search the table went on showing the rows of
		// the selection before, until the next click or key in it. The table is told now, and again when the rows
		// of this source arrive; the timer's task is shown as the selected row of every source.
		this.loading$ = source.loading$;
		this.sourceChanged?.unsubscribe();
		this.sourceChanged = source.onChanged().subscribe(() => {
			this.reselectTimerTask();
			this.changeDetector.markForCheck();
		});
		this.changeDetector.markForCheck();
	}

	private async mergeTaskWithStatistics(tasks: ITask[]): Promise<ITask[]> {
		// Early exit if no tasks
		if (!tasks?.length) {
			this.taskTableStore.update({ data: [] });
			return [];
		}

		const { organizationId, tenantId, user } = this.store;
		const employeeId = user?.employee?.id;
		const request = {
			organizationId,
			employeeId,
			tenantId,
			projectId: this.projectSelectorService.selectedId,
			organizationTeamId: this.teamSelectorService.selectedId
		};

		try {
			const taskIds = tasks.map((task) => task.id);
			const statistics = await this.timeTrackerService.getTasksStatistics({ ...request, taskIds });
			const merged = this.taskSelectorService.merge(tasks, statistics);
			// `merge` puts the tasks with statistics first: the rows go back to the order the table is sorted in
			const mergedItems = tasks.map((task) => merged.find(({ id }) => id === task.id) ?? task);
			this.taskTableStore.update({ data: mergedItems });
			return mergedItems;
		} catch (error) {
			console.error('Error fetching task statistics:', error);
			this.taskTableStore.update({ data: tasks });
			return tasks; // Fallback to original tasks in case of error
		}
	}

	private handleRowAutoSelection(): void {
		const { selectedId } = this.taskSelectorService;
		if (!selectedId || !this.smartTable?.grid) return;
		const row = this.findRowById(selectedId);
		if (row) {
			this.smartTable.grid.selectRow(row);
		}
	}

	private findRowById(id: string): any {
		return this.smartTable.grid.getRows().find((row) => row.getData().id === id);
	}

	private clearItem(): void {
		if (this.smartTable && this.smartTable.grid) {
			this.smartTable.grid.dataSet['willSelect'] = 'indexed';
			this.smartTable.grid.dataSet.deselectAll();
		}
	}
}
