import { ChangeDetectionStrategy, Component, Input } from '@angular/core';
import { NbDialogRef } from '@nebular/theme';
import { IOrganizationSprint, ITask, OrganizationSprintRollOverTarget, TaskStatusEnum } from '@gauzy/contracts';

const FINISHED = new Set<string>([TaskStatusEnum.DONE, TaskStatusEnum.COMPLETED, TaskStatusEnum.CANCELLED]);

/** Whether a task counts as finished; the server decides for real, this only counts for the dialog. */
export function isFinishedTask(task: Pick<ITask, 'status' | 'taskStatus'>): boolean {
	if (task.taskStatus?.isDone) return true;
	return FINISHED.has(String(task.status || task.taskStatus?.name || '').trim().toLowerCase());
}

/**
 * Asks where a completed sprint's unfinished tasks go, as Hubstaff Tasks does at the end of a sprint:
 * the next sprint (the default) or the backlog. Closes with the choice, or nothing when cancelled.
 */
@Component({
	selector: 'ga-complete-sprint-dialog',
	template: `
		<nb-card class="complete-sprint">
			<nb-card-header>{{ 'TASKS_PAGE.COMPLETE_SPRINT_DIALOG.TITLE' | translate: { name: sprint?.name } }}</nb-card-header>
			<nb-card-body>
				<p>
					{{ 'TASKS_PAGE.COMPLETE_SPRINT_DIALOG.SUMMARY' | translate: { done: finishedCount, open: unfinishedCount } }}
				</p>
				@if (unfinishedCount > 0) {
					<nb-radio-group [(value)]="moveTo" name="moveTo">
						<nb-radio value="next">{{ 'TASKS_PAGE.COMPLETE_SPRINT_DIALOG.MOVE_TO_NEXT' | translate }}</nb-radio>
						<nb-radio value="backlog">{{ 'TASKS_PAGE.COMPLETE_SPRINT_DIALOG.MOVE_TO_BACKLOG' | translate }}</nb-radio>
					</nb-radio-group>
				}
			</nb-card-body>
			<nb-card-footer class="actions">
				<button nbButton ghost (click)="dialogRef.close()">{{ 'BUTTONS.CANCEL' | translate }}</button>
				<button nbButton status="primary" (click)="dialogRef.close(moveTo)">
					{{ 'TASKS_PAGE.COMPLETE_SPRINT' | translate }}
				</button>
			</nb-card-footer>
		</nb-card>
	`,
	styles: [
		`
			.complete-sprint {
				min-width: 360px;
				max-width: 480px;
			}
			.actions {
				display: flex;
				justify-content: flex-end;
				gap: 0.5rem;
			}
		`
	],
	changeDetection: ChangeDetectionStrategy.OnPush,
	standalone: false
})
export class CompleteSprintDialogComponent {
	@Input() sprint: IOrganizationSprint;

	moveTo: OrganizationSprintRollOverTarget = 'next';

	constructor(public readonly dialogRef: NbDialogRef<CompleteSprintDialogComponent>) {}

	get finishedCount(): number {
		return (this.sprint?.tasks || []).filter(isFinishedTask).length;
	}

	get unfinishedCount(): number {
		return (this.sprint?.tasks || []).length - this.finishedCount;
	}
}
