import { formatDate } from '@angular/common';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	inject,
	input,
	LOCALE_ID,
	NgZone,
	output,
	ViewEncapsulation
} from '@angular/core';
import { TranslateService } from '@ngx-translate/core';
import { ID, ITask, ITaskViewGroupCount } from '@gauzy/contracts';
import { dueDateShown } from '@gauzy/ui-core/common';
import { ReactHostDirective } from '@gauzy/ui-react';
import { BoardField, BoardMove, boardOf, BoardRecord, moveChanges } from '../../models/board';
import { isOverdue } from '../task-list/task-list.component';
import { TaskBoard, TaskBoardProps } from './TaskBoard';

/**
 * The board layout of a saved view: its loaded tasks as cards in columns, drawn by SVAR Kanban (React, MIT) through
 * the React bridge. The columns are the view's grouping (statuses when it names none). A card dragged to another
 * column of a status, priority, size, project or sprint board emits the change for the page to send; the boards of
 * assignees, teams and labels (a task shows in each of its columns) are read only. The title of a card opens its
 * task. The board follows the view's rows as loaded.
 */
@Component({
	selector: 'ngx-task-views-board',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [ReactHostDirective],
	template: `<div class="board" [gaReactHost]="component" [props]="props()"></div>`,
	styleUrl: './board.component.scss',
	// The board is drawn by React, outside Angular's scoped styles: the rules are global, each under the host's tag.
	encapsulation: ViewEncapsulation.None
})
export class BoardComponent {
	private readonly translate = inject(TranslateService);
	private readonly locale = inject(LOCALE_ID);
	private readonly zone = inject(NgZone);

	readonly tasks = input<ITask[]>([]);
	readonly field = input<BoardField>('status');
	/** The organization's records of the field (statuses, projects, …): what the columns are named and ordered by. */
	readonly records = input<BoardRecord[]>([]);
	/** The platform's counts per column, when the tasks were counted by the board's field. */
	readonly counts = input<ITaskViewGroupCount[] | null>(null);
	readonly editable = input(false);

	readonly opened = output<ID>();
	readonly moved = output<BoardMove>();

	protected readonly component = TaskBoard as never;
	/** The language, so the words of the board follow a change of it. */
	private readonly language = this.translate.currentLang;

	protected readonly board = computed(() => {
		this.language();
		const none = this.translate.instant('TASK_VIEWS.GROUP.NO_VALUE');
		return boardOf(this.tasks(), this.field(), this.records(), this.counts(), (key) => (key ? '' : none));
	});

	protected readonly props = computed<Record<string, unknown>>(() => {
		const board = this.board();
		const field = board.field;
		const records = this.records();
		const props: TaskBoardProps = {
			columns: board.columns.map((column) => ({
				...column,
				label: column.label || this.translate.instant('TASK_VIEWS.FILTER.UNKNOWN')
			})),
			cards: board.cards.map(({ task, ...card }) => ({
				...card,
				due: task.dueDate ? formatDate(dueDateShown(task.dueDate), 'mediumDate', this.locale) : null,
				overdue: isOverdue(task)
			})),
			editable: this.editable() && board.movable,
			canDrop: (column) => !!moveChanges(field, column, records),
			onMove: (taskId, column) => {
				const changes = moveChanges(field, column, records);
				if (changes) this.zone.run(() => this.moved.emit({ taskId, field, changes }));
			},
			onOpen: (taskId) => this.zone.run(() => this.opened.emit(taskId))
		};
		return props as unknown as Record<string, unknown>;
	});
}
