import { ChangeDetectionStrategy, Component } from '@angular/core';
import { combineLatest, map, Observable, startWith } from 'rxjs';
import { Store } from '../../../services';
import { TimeTrackerQuery } from '../../../time-tracker/+state/time-tracker.query';
import { TimeTrackerStore } from '../../../time-tracker/+state/time-tracker.store';
import { TeamSelectorService } from './../team-selector/+state/team-selector.service';
import { NbIconModule } from '@nebular/theme';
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
    imports: [NbIconModule, ClientSelectorComponent, ProjectSelectorComponent, TeamSelectorComponent, TaskSelectorComponent, NoteComponent, AsyncPipe]
})
export class TimeTrackerFormComponent {
	constructor(
		private readonly timeTrackerQuery: TimeTrackerQuery,
		private readonly teamSelectorService: TeamSelectorService,
		private readonly timeTrackerStore: TimeTrackerStore,
		private readonly store: Store
	) {}
	/** The pencil: opens the change dialog of a running timer. */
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

	public get isShowTaskSelector$(): Observable<boolean> {
		return combineLatest([this.timeTrackerQuery.isExpanded$, this.timeTrackerQuery.isEditing$]).pipe(
			map(([expanded, editing]) => !expanded || editing)
		);
	}

	public get isShowTeamSelector$(): Observable<boolean> {
		return this.teamSelectorService.getAll$().pipe(
			map((teams) => (teams?.length ?? 0) > 0),
			startWith(true)
		);
	}

	public get isShowEdit$(): Observable<boolean> {
		return combineLatest([
			this.timeTrackerQuery.disabled$,
			this.timeTrackerQuery.isStarted$,
			this.timeTrackerQuery.isRemote$
		]).pipe(map(([started, disabled, remote]) => started && disabled && !remote));
	}
}
