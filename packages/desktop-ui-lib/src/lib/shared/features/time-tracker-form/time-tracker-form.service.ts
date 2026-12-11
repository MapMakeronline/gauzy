import { Injectable } from '@angular/core';
import { ClientSelectorService } from '../client-selector/+state/client-selector.service';
import { NoteService } from '../note/+state/note.service';
import { ProjectSelectorService } from '../project-selector/+state/project-selector.service';
import { SelectorElectronService } from '../../services/selector-electron.service';
import { TaskSelectorService } from '../task-selector/+state/task-selector.service';
import { isTaskOfProject } from '../task-selector/task-of-project';
import { TeamSelectorService } from '../team-selector/+state/team-selector.service';

export interface ITimeTrackerFormState {
	clientId: string;
	projectId: string;
	teamId: string;
	taskId: string;
	note: string;
}

/** How long a start or restart waits for a selection being read from the server, in milliseconds. */
const SELECTION_LOOKUP_TIMEOUT = 3000;

@Injectable({
	providedIn: 'root'
})
export class TimeTrackerFormService {
	constructor(
		private readonly clientSelectorService: ClientSelectorService,
		private readonly projectSelectorService: ProjectSelectorService,
		private readonly teamSelectorService: TeamSelectorService,
		private readonly taskSelectorService: TaskSelectorService,
		private readonly noteService: NoteService,
		private readonly selectorElectronService: SelectorElectronService
	) {}

	// Get the current state from all selector services
	public getState(): ITimeTrackerFormState {
		return {
			clientId: this.clientSelectorService.selectedId ?? '',
			projectId: this.projectSelectorService.selectedId ?? '',
			teamId: this.teamSelectorService.selectedId ?? '',
			taskId: this.taskSelectorService.selectedId ?? '',
			note: this.noteService.note ?? ''
		};
	}

	/**
	 * Puts a selection in the selectors.
	 *
	 * The order matters: selecting a team starts the project list over, and selecting a project starts the team and
	 * task lists over, while a selection made by id is first looked up in its list. So the task and the team go
	 * before the project (they are found in the lists as they still are), and the project, which is read from the
	 * server when its list no longer has it, after the team.
	 */
	public setState(state: Partial<ITimeTrackerFormState>): void {
		this.updateState(this.noteService, 'note', state.note);
		this.updateState(this.taskSelectorService, 'selected', state.taskId);
		this.updateState(this.teamSelectorService, 'selected', state.teamId);
		this.updateState(this.projectSelectorService, 'selected', state.projectId);
		this.updateState(this.clientSelectorService, 'selected', state.clientId);
	}

	/** GARD: whether the task selected may be tracked with the project selected (see `isTaskOfProject`). */
	public get isTaskOfProject(): boolean {
		return isTaskOfProject(this.taskSelectorService.selected, this.projectSelectorService.selectedId);
	}

	/**
	 * GARD: takes the task back when it is not a task of the project selected, here and in the selection the main
	 * process keeps for the next start. Selections still being read from the server are waited for first.
	 *
	 * @returns whether a task was taken back.
	 */
	public async dropTaskOfAnotherProject(): Promise<boolean> {
		await this.whenSelectionKnown();
		if (this.isTaskOfProject) {
			return false;
		}
		this.taskSelectorService.selected = null;
		this.selectorElectronService.update({ taskId: null });
		return true;
	}

	/**
	 * Waits for the project and task selected by id to be read from the server, but not for long: a start or a
	 * restart must not hang on a slow server (a task whose project is still unknown is not refused).
	 */
	public async whenSelectionKnown(timeout = SELECTION_LOOKUP_TIMEOUT): Promise<void> {
		let timer: ReturnType<typeof setTimeout>;
		await Promise.race([
			Promise.all([this.taskSelectorService.whenSelectedKnown(), this.projectSelectorService.whenSelectedKnown()]),
			new Promise((resolve) => (timer = setTimeout(resolve, timeout)))
		]);
		clearTimeout(timer);
	}

	private updateState(service: any, key: string, newValue: any): void {
		const current = key === 'selected' ? (service.selectedId ?? '') : service[key];
		// The same id (or the same emptiness) again changes nothing: the entry selected stays as it is.
		if (newValue !== undefined && current !== newValue && !(key === 'selected' && !current && !newValue)) {
			service[key] = newValue;
		} else if (key === 'selected' && newValue) {
			service.completeSelected?.(); // the same id, still without its entry
		}
	}
}
