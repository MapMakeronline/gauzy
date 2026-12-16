import { ChangeDetectionStrategy, Component } from '@angular/core';
import { combineLatest, map, Observable, of, startWith } from 'rxjs';
import { Store } from '../../../services';
import { TimeTrackerQuery } from '../../../time-tracker/+state/time-tracker.query';
import { TimeTrackerStore } from '../../../time-tracker/+state/time-tracker.store';
import { TeamSelectorService } from './../team-selector/+state/team-selector.service';
import { TaskSelectorService } from '../task-selector/+state/task-selector.service';
import { isWithoutSprint, sprintNameOf } from '../../../time-tracker/task-sprint';
import { NbButtonModule, NbIconModule } from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { ClientSelectorComponent } from '../client-selector/client-selector.component';
import { ProjectSelectorComponent } from '../project-selector/project-selector.component';
import { TeamSelectorComponent } from '../team-selector/team-selector.component';
import { TaskSelectorComponent } from '../task-selector/task-selector.component';
import { NoteComponent } from '../note/note.component';
import { AsyncPipe } from '@angular/common';

@Component({
    selector: 'gauzy-time-tracker-form',
    templateUrl: './time-tracker-form.component.html',
    styleUrls: ['./time-tracker-form.component.scss'],
    changeDetection: ChangeDetectionStrategy.OnPush,
    imports: [NbButtonModule, NbIconModule, TranslatePipe, ClientSelectorComponent, ProjectSelectorComponent, TeamSelectorComponent, TaskSelectorComponent, NoteComponent, AsyncPipe]
})
export class TimeTrackerFormComponent {
	constructor(
		private readonly timeTrackerQuery: TimeTrackerQuery,
		private readonly teamSelectorService: TeamSelectorService,
		private readonly timeTrackerStore: TimeTrackerStore,
		private readonly store: Store,
		private readonly taskSelectorService?: TaskSelectorService
	) {}

	/**
	 * GARD: the sprint of the task chosen, shown under the task field: its name, or `name: null` for a task in no
	 * sprint ("No sprint"). Nothing (`null`) without a task, or for a task whose sprint is not known here.
	 */
	public get sprint$(): Observable<{ name: string | null } | null> {
		return (this.taskSelectorService?.selected$ ?? of(null)).pipe(
			map((task) => {
				const name = sprintNameOf(task);
				return name || isWithoutSprint(task) ? { name } : null;
			})
		);
	}

	/** The button "Change task": opens the change dialog of a running timer. */
	public onChange(event: Event) {
		this.openChangeDialog();
		event.preventDefault();
	}

	/**
	 * GARD: a click on the client, project, team, task or note while the timer runs opens the change dialog too, so
	 * the task is changed WITHOUT stopping the timer (the fields are locked then; they used to answer only with the
	 * tooltip "stop the timer before changing the task"). With the timer stopped the click is the field's own.
	 */
	public onFieldClick(event: Event) {
		if (this.openChangeDialog()) {
			event.preventDefault();
			event.stopPropagation();
		}
	}

	/**
	 * Opens the change dialog (`TimeTrackerComponent` opens it once `isEditing` is set) when the timer runs, was
	 * started on this computer, and the dialog is not open yet.
	 *
	 * @returns whether it was opened.
	 */
	private openChangeDialog(): boolean {
		if (this.store.isOffline || !this.timeTrackerQuery.canChangeRunning) {
			return false;
		}
		this.timeTrackerStore.update({ isEditing: true });
		return true;
	}

	public get canChangeRunning$(): Observable<boolean> {
		return this.timeTrackerQuery.canChangeRunning$;
	}

	/**
	 * GARD: the task field is always there. It used to go away in the expanded window (the task table next to it
	 * selects the task), and the left part then did not say which task the timer runs with: not for a timer shown
	 * from another computer, and not for a task on another page of the table.
	 */
	public get isShowTaskSelector$(): Observable<boolean> {
		return of(true);
	}

	/**
	 * GARD: the client field is shown only when the organization requires a client on every time entry (the timer
	 * could not start otherwise). The same client can still be set in the change dialog when the organization has
	 * clients.
	 */
	public get isShowClientSelector$(): Observable<boolean> {
		return this.organization$.pipe(map((organization) => organization?.requireClient === true));
	}

	/** GARD: the description field is shown only when the organization requires a description. */
	public get isShowNote$(): Observable<boolean> {
		return this.organization$.pipe(map((organization) => organization?.requireDescription === true));
	}

	private get organization$(): Observable<{ requireClient?: boolean; requireDescription?: boolean } | null> {
		return this.store?.selectedOrganization$ ?? of(null);
	}

	public get isShowTeamSelector$(): Observable<boolean> {
		return this.teamSelectorService.getAll$().pipe(
			map((teams) => (teams?.length ?? 0) > 0),
			startWith(true)
		);
	}

	/**
	 * Whether the button "Change task" is there: the timer runs and was started on this computer. It stays while
	 * the change dialog is open, so the window behind the dialog does not jump.
	 */
	public get isShowEdit$(): Observable<boolean> {
		return combineLatest([this.timeTrackerQuery.isStarted$, this.timeTrackerQuery.isRemote$]).pipe(
			map(([started, remote]) => started && !remote)
		);
	}
}
