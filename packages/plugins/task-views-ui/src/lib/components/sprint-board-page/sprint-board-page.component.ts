import { formatDate } from '@angular/common';
import { HttpClient, HttpParams } from '@angular/common/http';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	ElementRef,
	inject,
	LOCALE_ID,
	OnInit,
	signal
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { Router } from '@angular/router';
import { NbButtonModule, NbCardModule, NbIconModule, NbSelectModule, NbSpinnerModule, NbTooltipModule } from '@nebular/theme';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { combineLatest, firstValueFrom, Observable, of } from 'rxjs';
import { distinctUntilChanged, filter, map, switchMap } from 'rxjs/operators';
import { ID, IOrganizationSprint, IPagination, ITask, PermissionsEnum } from '@gauzy/contracts';
import { API_PREFIX } from '@gauzy/ui-core/common';
import { Store, ToastrService } from '@gauzy/ui-core/core';
import { TASK_PAGE_LINK, TASK_SELECTION_LIMIT, TASK_VIEWS_RELATIONS } from '../../task-views-ui.constants';
import { BoardMove } from '../../models/board';
import { bulkRequest, statusChanges, summarizeOutcome } from '../../models/bulk-undo';
import {
	currentSprint,
	datedSprints,
	SPRINT_COLUMN_STATUS,
	SPRINT_COLUMNS,
	SprintColumn,
	sprintColumnOf
} from '../../models/current-sprint';
import { TaskViewsApiService, TaskViewsScope } from '../../services/task-views-api.service';
import { TaskViewsAvailabilityService } from '../../services/task-views-availability.service';
import { EMPTY_OPTIONS, TaskViewsOptionsService } from '../../services/task-views-options.service';
import { BoardComponent } from '../board/board.component';
import { browserStorage } from '../../models/last-view';
import { readSprintBoardHidden, writeSprintBoardHidden } from '../../models/sprint-board-columns';

/** A page of the sprint's tasks (the platform's maximum for the tasks' pagination). */
const SPRINT_PAGE = 100;

/**
 * Tasks → Sprint: the board of the sprint running today, its tasks in the columns of the organization's statuses.
 * The sprint is found from its dates (its status is set by hand), and another sprint can be picked above the board.
 * A card dragged to another column sets the task's status; the title of a card opens the task.
 */
@Component({
	selector: 'ngx-task-views-sprint-board-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		FormsModule,
		NbButtonModule,
		NbCardModule,
		NbIconModule,
		NbSelectModule,
		NbSpinnerModule,
		NbTooltipModule,
		TranslatePipe,
		BoardComponent
	],
	templateUrl: './sprint-board-page.component.html',
	styleUrl: './sprint-board-page.component.scss',
	host: { '(window:resize)': 'fit()' }
})
export class SprintBoardPageComponent implements OnInit {
	private readonly http = inject(HttpClient);
	private readonly api = inject(TaskViewsApiService);
	private readonly optionsService = inject(TaskViewsOptionsService);
	private readonly availability = inject(TaskViewsAvailabilityService);
	private readonly store = inject(Store);
	private readonly router = inject(Router);
	private readonly toastr = inject(ToastrService);
	private readonly locale = inject(LOCALE_ID);
	private readonly destroyRef = inject(DestroyRef);
	private readonly translate = inject(TranslateService);
	private readonly host = inject(ElementRef<HTMLElement>);
	/** The language, so the names of the columns follow a change of it. */
	private readonly language = this.translate.currentLang;

	protected readonly scope = signal<TaskViewsScope | null>(null);
	/** The columns the person hides on this tab, kept in the browser (the tab has no saved view). */
	protected readonly hiddenColumns = signal<string[]>([]);
	private columnsScope: { userId?: string | null; organizationId?: string | null } = {};
	protected readonly sprints = signal<IOrganizationSprint[]>([]);
	protected readonly sprintId = signal<ID | null>(null);
	protected readonly tasks = signal<ITask[]>([]);
	protected readonly loading = signal(false);
	protected readonly failed = signal(false);
	protected readonly busy = signal(false);
	private readonly options = signal(EMPTY_OPTIONS);
	/** The read the board waits for: an older one that answers late is dropped. */
	private read = 0;

	private readonly rolePermissions = toSignal(
		(this.store.userRolePermissions$ as Observable<unknown> | undefined) ?? of(null),
		{ initialValue: null }
	);
	protected readonly canEdit = computed(() => {
		this.rolePermissions();
		try {
			return this.store.hasAnyPermission(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT);
		} catch {
			return false;
		}
	});

	/** The organization's statuses, named in the reader's language where the board knows the status. */
	protected readonly statuses = computed(() => {
		this.language();
		return this.options().status.map((status) => {
			const key = `TASK_VIEWS.SPRINT.STATUS.${status.value}`;
			const named = status.value ? this.translate.instant(key) : key;
			return named && named !== key ? { ...status, label: named } : status;
		});
	});
	protected readonly sprint = computed(() => this.sprints().find((s) => s.id === this.sprintId()) ?? null);
	protected readonly isCurrent = computed(() => {
		const sprint = this.sprint();
		return !!sprint && sprint.id === currentSprint(this.sprints())?.id;
	});
	/** The employee picked beside the sprint (null: everyone). Kept when another sprint is picked. */
	protected readonly employeeId = signal<string | null>(null);
	/** The people with a task in the sprint, by name, with how many tasks each has in it. */
	protected readonly people = computed(() => {
		const names = new Map(this.options().assignees.map((person) => [String(person.id), person.label]));
		const counted = new Map<string, number>();
		for (const task of this.tasks())
			for (const member of task.members ?? []) {
				const id = String(member.id);
				counted.set(id, (counted.get(id) ?? 0) + 1);
			}
		return [...counted.entries()]
			.map(([id, count]) => ({
				id,
				count,
				name:
					names.get(id) ??
					[(this.memberOf(id)?.user?.firstName ?? ''), (this.memberOf(id)?.user?.lastName ?? '')].join(' ').trim() ??
					id
			}))
			.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
	});
	/** The tasks the board shows: the sprint's, of the picked employee only when one is picked. */
	protected readonly shownTasks = computed(() => {
		const employee = this.employeeId();
		const mine = employee
			? this.tasks().filter((task) => (task.members ?? []).some((m) => String(m.id) === employee))
			: this.tasks();
		// The picked person first on each card of a shared task, so the card reads as theirs.
		const shown = employee
			? mine.map((task) => ({
					...task,
					members: [...(task.members ?? [])].sort(
						(a, b) => Number(String(b.id) === employee) - Number(String(a.id) === employee)
					)
				}))
			: mine;
		// In each column: personal tasks (one person) before shared ones, then the newest first.
		const shared = (task: ITask) => ((task.members ?? []).length > 1 ? 1 : 0);
		const created = (task: ITask) => new Date(task.createdAt ?? 0).getTime() || 0;
		return [...shown].sort((a, b) => shared(a) - shared(b) || created(b) - created(a));
	});
	/** The board's own columns (the office's workflow), named in the reader's language. */
	protected readonly columns = computed(() => {
		this.language();
		return SPRINT_COLUMNS.map((key, order) => ({
			id: key as ID,
			label: this.translate.instant(`TASK_VIEWS.SPRINT.COLUMN.${key}`),
			value: key,
			order,
			color: null
		}));
	});
	/** Each task under its column: the board files it by the column's key, in place of its status. */
	protected readonly boardTasks = computed(() => {
		const statuses = this.options().status;
		return this.shownTasks().map(
			(task) => {
				const column = sprintColumnOf(task, statuses);
				return { ...task, taskStatusId: column, taskStatus: undefined, status: column } as unknown as ITask;
			}
		);
	});

	private memberOf(id: string) {
		for (const task of this.tasks()) {
			const member = (task.members ?? []).find((m) => String(m.id) === id);
			if (member) return member;
		}
		return null;
	}

	/** Another employee picked beside the sprint ('' for everyone). */
	protected pickEmployee(id: string | null): void {
		this.employeeId.set(id || null);
	}
	protected readonly dates = computed(() => {
		const sprint = this.sprint();
		if (!sprint?.startDate || !sprint?.endDate) return '';
		// Numbers only: the same in every language (7.12 – 11.12.2026).
		return `${formatDate(sprint.startDate, 'd.MM', this.locale)} – ${formatDate(sprint.endDate, 'd.MM.y', this.locale)}`;
	});

	ngOnInit(): void {
		const scope$ = combineLatest([this.availability.available$, this.availability.scope$]).pipe(
			filter(([available, scope]) => available && !!scope),
			map(([, scope]) => scope!),
			distinctUntilChanged((a, b) => a.organizationId === b.organizationId && a.userId === b.userId),
			takeUntilDestroyed(this.destroyRef)
		);
		scope$.subscribe((scope) => {
			this.scope.set({ organizationId: scope.organizationId, ...(scope.tenantId ? { tenantId: scope.tenantId } : {}) });
			this.columnsScope = { userId: scope.userId, organizationId: scope.organizationId };
			this.hiddenColumns.set(readSprintBoardHidden(browserStorage(), this.columnsScope));
			void this.loadSprints();
		});
		scope$
			.pipe(switchMap((scope) => this.optionsService.options(scope)))
			.subscribe((options) => this.options.set(options));
	}

	/** Hides the columns given, at once, and keeps them for the next visit. */
	protected setHiddenColumns(ids: string[]): void {
		this.hiddenColumns.set(ids);
		writeSprintBoardHidden(browserStorage(), this.columnsScope, ids);
	}

	/** The organization's sprints with dates, and the board of the one running today. */
	protected async loadSprints(): Promise<void> {
		const scope = this.scope();
		if (!scope) return;
		this.loading.set(true);
		this.failed.set(false);
		try {
			const params = new HttpParams().set('data', JSON.stringify({ findInput: scope }));
			const answer = await firstValueFrom(
				this.http.get<IPagination<IOrganizationSprint> | IOrganizationSprint[]>(
					`${API_PREFIX}/organization-sprint`,
					{ params }
				)
			);
			const sprints = datedSprints(Array.isArray(answer) ? answer : (answer?.items ?? []));
			this.sprints.set(sprints);
			this.sprintId.set((currentSprint(sprints)?.id as ID) ?? null);
			await this.loadTasks();
		} catch {
			this.failed.set(true);
			this.loading.set(false);
		}
	}

	/** Another sprint picked above the board. */
	protected pick(id: ID): void {
		this.sprintId.set(id);
		void this.loadTasks();
	}

	/** Back to the sprint running today. */
	protected today(): void {
		const sprint = currentSprint(this.sprints());
		if (sprint) this.pick(sprint.id as ID);
	}

	/** Every task of the sprint, page after page. */
	protected async loadTasks(): Promise<void> {
		const scope = this.scope();
		const sprintId = this.sprintId();
		const read = ++this.read;
		if (!scope || !sprintId) {
			this.tasks.set([]);
			this.loading.set(false);
			return;
		}
		this.loading.set(true);
		this.failed.set(false);
		try {
			const tasks: ITask[] = [];
			// The tasks' pagination counts its pages from 1 (`skip` is the page, not a row offset).
			for (let page = 1; ; page++) {
				let params = new HttpParams()
					.set('where[organizationId]', scope.organizationId)
					.set('where[organizationSprintId]', sprintId)
					.set('take', SPRINT_PAGE)
					.set('skip', page);
				if (scope.tenantId) params = params.set('where[tenantId]', scope.tenantId);
				for (const relation of TASK_VIEWS_RELATIONS) params = params.append('relations[]', relation);
				const answer = await firstValueFrom(
					this.http.get<IPagination<ITask>>(`${API_PREFIX}/tasks/pagination`, { params })
				);
				const items = answer?.items ?? [];
				tasks.push(...items);
				if (!items.length || tasks.length >= (answer?.total ?? 0)) break;
			}
			if (read === this.read) {
				this.tasks.set(tasks);
				this.fitSoon();
			}
		} catch {
			if (read === this.read) this.failed.set(true);
		} finally {
			if (read === this.read) this.loading.set(false);
		}
	}

	/**
	 * Makes the board as tall as the window leaves it, so the page itself does not scroll (only the columns do): the
	 * head above it takes one line or two, as the width lets the filters stand beside the title or below it.
	 */
	protected fit(): void {
		const board = this.host.nativeElement.querySelector('ngx-task-views-board .board') as HTMLElement | null;
		const page = this.host.nativeElement.closest('nb-layout-column') as HTMLElement | null;
		if (!board || !page) return;
		board.style.height = '';
		const over = page.scrollHeight - page.clientHeight;
		if (over > 0) board.style.height = `${Math.max(400, board.getBoundingClientRect().height - over - 2)}px`;
	}

	/** Fits the board once the browser has drawn what changed (the board appears, the head wraps). */
	private fitSoon(): void {
		setTimeout(() => this.fit(), 50);
		setTimeout(() => this.fit(), 600);
	}

	protected openTask(id: ID): void {
		void this.router.navigate([TASK_PAGE_LINK, id]);
	}

	/** A card dropped in another column: the task takes that status. When it does not, the board is read again. */
	protected async moveCard(move: BoardMove): Promise<void> {
		const scope = this.scope();
		// The card names its new column: the organization's status of that column is what the task takes.
		const column = String(move.changes.taskStatusId ?? '') as SprintColumn;
		const task = this.tasks().find((candidate) => String(candidate.id) === String(move.taskId));
		const from = task ? sprintColumnOf(task, this.options().status) : null;
		const status = this.options().status.find((record) => record.value === SPRINT_COLUMN_STATUS[column]);
		// Between the two open columns only the people on the task change, and that is done on the task itself.
		const changes = status && SPRINT_COLUMN_STATUS[column] !== (from && SPRINT_COLUMN_STATUS[from])
			? statusChanges({ id: status.id, value: status.value, name: status.value ?? status.label } as never)
			: null;
		const built =
			scope && changes && this.canEdit() && !this.busy()
				? bulkRequest([move.taskId], changes, scope, TASK_SELECTION_LIMIT)
				: null;
		if (!scope || !built || 'refusal' in built) {
			void this.loadTasks();
			return;
		}
		this.busy.set(true);
		try {
			const outcome = await firstValueFrom(this.api.bulkUpdate(built.request));
			const summary = summarizeOutcome(outcome);
			if (summary.refused) {
				this.toastr.warning('TASK_VIEWS.SPRINT.MOVE_REFUSED');
				void this.loadTasks();
			} else {
				this.api.notify('tasks');
				await this.loadTasks();
			}
		} catch {
			this.toastr.danger('TASK_VIEWS.SPRINT.MOVE_FAILED');
			void this.loadTasks();
		} finally {
			this.busy.set(false);
		}
	}
}
