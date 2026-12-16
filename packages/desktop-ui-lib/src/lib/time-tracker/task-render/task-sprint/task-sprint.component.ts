import { ChangeDetectionStrategy, Component } from '@angular/core';
import { sprintNameOf } from '../../task-sprint';
import { TaskRenderComponent } from '../task-render.component';

/** GARD: the cell "Sprint" of the task table: the name of the task's sprint, empty for a task without one. */
@Component({
	selector: 'gauzy-task-sprint',
	template: `<span class="sprint" [title]="name">{{ name }}</span>`,
	styles: [
		`
			.sprint {
				font-weight: 500;
				color: var(--gauzy-text-color-1);
				overflow-wrap: anywhere;
			}
		`
	],
	changeDetection: ChangeDetectionStrategy.Eager
})
export class TaskSprintComponent extends TaskRenderComponent {
	public get name(): string {
		return sprintNameOf(this.task) ?? '';
	}
}
