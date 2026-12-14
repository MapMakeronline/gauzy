import { ChangeDetectionStrategy, Component, OnDestroy, OnInit } from '@angular/core';
import { FormControl, FormGroup, FormsModule, ReactiveFormsModule } from '@angular/forms';
import { distinctUntilChange } from '@gauzy/ui-core/common';
import { NbDialogRef, NbCardModule, NbButtonModule, NbIconModule } from '@nebular/theme';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { combineLatest, concatMap, filter, map, Observable, startWith, tap } from 'rxjs';
import { TimeTrackerQuery } from '../+state/time-tracker.query';
import { IgnitionState, TimeTrackerStore } from '../+state/time-tracker.store';
import { Store } from '../../services';
import { ClientSelectorService } from '../../shared/features/client-selector/+state/client-selector.service';
import { ProjectSelectorService } from '../../shared/features/project-selector/+state/project-selector.service';
import { TaskSelectorService } from '../../shared/features/task-selector/+state/task-selector.service';
import { TeamSelectorService } from '../../shared/features/team-selector/+state/team-selector.service';
import {
	ITimeTrackerFormState,
	TimeTrackerFormService
} from '../../shared/features/time-tracker-form/time-tracker-form.service';
import { DynamicSelectorValidation } from '../../shared/utils/validation/dynamic-selector-factory.validator';
import { AsyncPipe } from '@angular/common';
import { ClientSelectorComponent } from '../../shared/features/client-selector/client-selector.component';
import { ErrorMessageComponent } from '../../shared/components/ui/error-message/error-message.component';
import { ProjectSelectorComponent } from '../../shared/features/project-selector/project-selector.component';
import { TeamSelectorComponent } from '../../shared/features/team-selector/team-selector.component';
import { TaskSelectorComponent } from '../../shared/features/task-selector/task-selector.component';
import { SpinnerButtonDirective } from '../../directives/spinner-button.directive';
import { TranslatePipe } from '@ngx-translate/core';
import { isTaskRequired, isTeamRequired } from '../timer-required-fields';
import { offeredField } from './offered-field';
import { isTaskOfProject } from '../../shared/features/task-selector/task-of-project';
import { isWholeEntry } from '../../shared/+state/selector.store';

@UntilDestroy({ checkProperties: true })
@Component({
	selector: 'gauzy-timer-tracker-change-dialog',
	templateUrl: './timer-tracker-change-dialog.component.html',
	styleUrls: ['./timer-tracker-change-dialog.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		FormsModule,
		ReactiveFormsModule,
		NbCardModule,
		ClientSelectorComponent,
		ErrorMessageComponent,
		ProjectSelectorComponent,
		TeamSelectorComponent,
		TaskSelectorComponent,
		NbButtonModule,
		SpinnerButtonDirective,
		NbIconModule,
		AsyncPipe,
		TranslatePipe
	]
})
export class TimerTrackerChangeDialogComponent implements OnInit, OnDestroy {
	private lastSelectorState: ITimeTrackerFormState;
	/** What the timer runs with when the dialog opens. */
	private runningState: ITimeTrackerFormState;
	public form: FormGroup = new FormGroup({
		clientId: new FormControl(null, this.requiredValidator(this.organization?.requireClient)),
		projectId: new FormControl(null, this.requiredValidator(this.organization?.requireProject)),
		teamId: new FormControl(null, this.requiredValidator(isTeamRequired(this.organization))),
		taskId: new FormControl(null, this.requiredValidator(isTaskRequired(this.organization))),
		// GARD: the dialog has no note field, so a note is never required here (an organization with "description
		// required" could not apply the change at all); the note of the running timer is kept as it is.
		note: new FormControl(null)
	});
	/**
	 * GARD: the client and the team are offered only when there is something to offer. An organization without
	 * clients (or teams) had two fields in the dialog that could only stay empty.
	 */
	public showClient$: Observable<boolean>;
	public showTeam$: Observable<boolean>;

	constructor(
		private dialogRef: NbDialogRef<TimerTrackerChangeDialogComponent>,
		private readonly timeTrackerStore: TimeTrackerStore,
		private readonly timeTrackerQuery: TimeTrackerQuery,
		private readonly timeTrackerFormService: TimeTrackerFormService,
		private readonly projectSelectorService: ProjectSelectorService,
		private readonly teamSelectorService: TeamSelectorService,
		private readonly taskSelectorService: TaskSelectorService,
		private readonly clientSelectorService: ClientSelectorService,
		private readonly store: Store
	) {}

	public ngOnInit(): void {
		this.timeTrackerQuery.ignition$
			.pipe(
				filter(({ state }) => state === IgnitionState.STOPPED),
				tap(() => this.dismiss()),
				untilDestroyed(this)
			)
			.subscribe();
		this.timeTrackerQuery.ignition$
			.pipe(
				filter(({ state }) => state === IgnitionState.RESTARTED),
				// (the mode the timer was started in stays)
				tap(() => this.timeTrackerStore.ignition({ state: IgnitionState.STARTED })),
				tap(() => this.dismiss(this.lastSelectorState)),
				untilDestroyed(this)
			)
			.subscribe();
		this.setCurrentState();
		this.showClient$ = offeredField(
			this.clientSelectorService.getAll$(),
			this.runningState?.clientId,
			this.organization?.requireClient
		);
		this.showTeam$ = offeredField(
			this.teamSelectorService.getAll$(),
			this.runningState?.teamId,
			isTeamRequired(this.organization)
		);
		// GARD: the lists of this dialog show what ITS form has chosen. The list services are shared with the main
		// window and read the project from the stores, which keep what the timer runs with: without the filters
		// below a search, the next page and the automatic pages of the task list were asked for the OLD project, and
		// the tasks of two projects ended up in one list.
		this.applyScope();
		combineLatest([
			this.form.get('clientId').valueChanges.pipe(startWith(this.clientSelectorService.selectedId)),
			this.form.get('teamId').valueChanges.pipe(startWith(this.teamSelectorService.selectedId))
		])
			.pipe(
				distinctUntilChange(),
				tap(() => this.applyScope()),
				tap(() => this.projectSelectorService.resetPage()),
				concatMap(() => this.projectSelectorService.load()),
				untilDestroyed(this)
			)
			.subscribe();
		this.form
			.get('projectId')
			.valueChanges.pipe(
				distinctUntilChange(),
				tap((projectId) => this.dropTaskOfAnotherProject(projectId)),
				tap(() => this.applyScope()),
				tap(() => this.teamSelectorService.resetPage()),
				tap(() => this.taskSelectorService.resetPage()),
				concatMap(() => Promise.allSettled([this.teamSelectorService.load(), this.taskSelectorService.load()])),
				untilDestroyed(this)
			)
			.subscribe();
		this.form
			.get('teamId')
			.valueChanges.pipe(
				distinctUntilChange(),
				tap(() => this.applyScope()),
				tap(() => this.taskSelectorService.resetPage()),
				concatMap(() => this.taskSelectorService.load()),
				untilDestroyed(this)
			)
			.subscribe();
	}

	/**
	 * The dialog is gone (applied, cancelled, Escape, the timer stopped): the lists go back to what the main window
	 * has selected. Without this a cancelled dialog left the tasks of the project looked at in the main window's
	 * list, under another project.
	 */
	public ngOnDestroy(): void {
		const lists = [this.projectSelectorService, this.teamSelectorService, this.taskSelectorService];
		for (const list of lists) {
			list.setScope(null);
			list.resetPage();
		}
		void Promise.allSettled(lists.map((list) => list.load()));
	}

	/** Lists the projects of the form's client and team, and the teams and tasks of the form's project. */
	private applyScope(): void {
		// (each control's own value: inside a control's `valueChanges` the form's value is not updated yet)
		const [clientId, teamId, projectId] = ['clientId', 'teamId', 'projectId'].map((name) => this.form.get(name).value);
		this.projectSelectorService.setScope({
			organizationContactId: clientId || null,
			organizationTeamId: teamId || null
		});
		this.teamSelectorService.setScope({ projectId: projectId || null });
		this.taskSelectorService.setScope({ projectId: projectId || null, organizationTeamId: teamId || null });
	}

	/**
	 * GARD: the project changed in the form: a task of another project is taken out of the form (the field empties,
	 * and with "task required" Apply waits for a task of the new project). It used to stay, and Apply restarted the
	 * timer with a project and a task of two different projects.
	 */
	private dropTaskOfAnotherProject(projectId: string): void {
		const taskId = this.form.get('taskId').value;
		if (!taskId) {
			return;
		}
		const task = this.taskSelectorService.find(taskId);
		// A task the lists do not know (or know only by its id: it is still being read from the server, or the
		// reading failed) cannot be checked. The pair the timer runs with stays as it is: the server runs it, and
		// dropping the task here took it off the time log when only the note was changed. Any other such task goes
		// when a project is chosen.
		const isRunningPair =
			taskId === this.runningState?.taskId && (projectId || null) === (this.runningState?.projectId || null);
		const keeps = isWholeEntry(task) ? isTaskOfProject(task, projectId) : isRunningPair || !projectId;
		if (!keeps) {
			this.form.get('taskId').setValue(null);
		}
	}

	private setCurrentState() {
		this.runningState = this.timeTrackerFormService.getState();
		this.form.patchValue(this.runningState);
	}

	public applyChanges() {
		if (this.form.invalid) return;
		// Never a pair of two projects, whatever led to it.
		this.dropTaskOfAnotherProject(this.form.get('projectId').value);
		if (this.form.invalid) return;
		// GARD: "Apply" with nothing changed is not a change. It used to end the running time log and start a new
		// one on the same task: two short entries where the employee did nothing.
		if (this.isUnchanged()) {
			this.dismiss();
			return;
		}
		this.lastSelectorState = this.form.value;
		this.timeTrackerStore.ignition({ state: IgnitionState.RESTARTING, data: this.form.value });
	}

	/** The form holds exactly what the timer runs with. */
	private isUnchanged(): boolean {
		if (!this.runningState) {
			return false;
		}
		const fields: (keyof ITimeTrackerFormState)[] = ['clientId', 'projectId', 'teamId', 'taskId', 'note'];
		return fields.every((field) => (this.form.get(field)?.value || null) === (this.runningState[field] || null));
	}

	public get isRestarting$(): Observable<boolean> {
		return this.timeTrackerQuery.ignition$.pipe(
			map(({ state }) => state !== IgnitionState.STARTED),
			startWith(false)
		);
	}

	public get expanded$(): Observable<boolean> {
		return this.timeTrackerQuery.isExpanded$;
	}

	public dismiss(data?) {
		this.timeTrackerStore.update({ isEditing: false });
		this.dialogRef.close(data);
	}

	public get organization() {
		return this.store.selectedOrganization;
	}

	public requiredValidator(value: boolean) {
		return DynamicSelectorValidation.requiredValidator(value);
	}
}
