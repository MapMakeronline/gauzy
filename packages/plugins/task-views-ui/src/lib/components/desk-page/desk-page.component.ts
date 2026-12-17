import { HttpClient, HttpParams } from '@angular/common/http';
import {
	ChangeDetectionStrategy,
	Component,
	computed,
	DestroyRef,
	effect,
	inject,
	OnInit,
	signal,
	untracked
} from '@angular/core';
import { takeUntilDestroyed, toSignal } from '@angular/core/rxjs-interop';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';
import {
	NbButtonModule,
	NbCardModule,
	NbIconModule,
	NbInputModule,
	NbSpinnerModule,
	NbTooltipModule
} from '@nebular/theme';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import { firstValueFrom, interval, Observable, of } from 'rxjs';
import { filter } from 'rxjs/operators';
import {
	IGetTimeLogInput,
	IOrganizationSprint,
	IOrganizationSprintSummary,
	IPagination,
	ITask,
	PermissionsEnum
} from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { Store, TimesheetService, TimesheetStatisticsService, ToastrService } from '@gauzy/ui-core/core';
import {
	PROJECTS_PORTFOLIO_LINK,
	TASK_GANTT_LINK,
	TASK_MY_LINK,
	TASK_PAGE_LINK,
	TASK_SPRINT_LINK,
	TASK_VIEWS_RELATIONS,
	TIME_LEDGER_LINK
} from '../../task-views-ui.constants';
import { currentSprint, datedSprints, SPRINT_COLUMNS, SprintColumn, sprintColumnOf } from '../../models/current-sprint';
import {
	apiRange,
	addDays,
	dayKey,
	entriesOfLogs,
	formatMinutes,
	formatMoney,
	fromDayKey,
	LEDGER_DAY_NORM_MIN,
	ledgerAccess,
	LedgerEntry,
	LedgerPerson,
	LedgerTimeLog,
	weekStart,
	workingNow
} from '../../models/time-ledger';
import {
	deskAlerts,
	deskApps,
	DeskApp,
	DeskShot,
	deskShots,
	DeskSlotInput,
	shotPeople,
	deskCost,
	deskKpis,
	DeskProjectInput,
	deskRole,
	DESK_WEEK_LIMIT_MIN,
	expectedMinutes,
	minutesByDay,
	parseRate,
	riskProjects,
	sprintBreakdown,
	sprintProgress,
	untaskedPrevious,
	upcomingDeadlines,
	weekHours,
	workdaysOfWeek
} from '../../models/desk';
import { plannedHoursOf, planTotals } from '../../models/sprint-plan';
import { taskReferenceOf } from '../../models/task-reference';
import { TaskViewsAvailabilityService, TaskViewsUserScope } from '../../services/task-views-availability.service';
import { EMPTY_OPTIONS, personName, TaskViewsOptionsService } from '../../services/task-views-options.service';

/** How often who works now and today's hours are read again. */
const REFRESH_MS = 60_000;
/** A page of tasks (the platform's maximum for the tasks' pagination). */
const TASK_PAGE = 100;
/** The most of one person's tasks read. */
const MY_TASKS_MAX = 200;
/** Days of time logs read back (the previous working day and this week, at least; the month for the cost). */
const RECENT_DAYS = 14;
/** The colours of the people's initials (the prototype's). */
const AVATAR_COLORS = [
	'#6e49e8',
	'#0095ff',
	'#00a37a',
	'#e07b00',
	'#d63384',
	'#3366cc',
	'#8a5a00',
	'#b53f3f',
	'#5b7a00',
	'#0e7c86'
];

/**
 * [GARD] Pulpit: the start page after signing in, a mock-up of the prototype Mestwin accepted on 17.12.2026.
 *
 * The manager's view (the Gauzy roles of `gard-desk-managers.ts`: owner and managers) shows the team: the current sprint, who works now, the
 * alerts, the projects near their end date, everyone's hours this week and (with the right to see amounts) the labour
 * cost, where a person without a rate gets a field to type one. The employee's view shows the reader's own day: their
 * hours today and this week, their Timer, their tasks of the sprint and their deadlines; never other people's hours.
 *
 * The figures come from where the other GARD pages read them (the time logs as Ewidencja czasu, the sprint and its
 * summary as Sprint, the tasks as Moje zadania, the projects as Projekty). What Gauzy does not have yet is shown as an
 * example and marked „przykład”.
 */
@Component({
	selector: 'ngx-task-views-desk-page',
	changeDetection: ChangeDetectionStrategy.OnPush,
	imports: [
		FormsModule,
		RouterLink,
		NbButtonModule,
		NbCardModule,
		NbIconModule,
		NbInputModule,
		NbSpinnerModule,
		NbTooltipModule,
		TranslatePipe
	],
	templateUrl: './desk-page.component.html',
	styleUrl: './desk-page.component.scss'
})
export class DeskPageComponent implements OnInit {
	private readonly http = inject(HttpClient);
	private readonly store = inject(Store);
	private readonly timesheets = inject(TimesheetService);
	private readonly statistics = inject(TimesheetStatisticsService);
	private readonly availability = inject(TaskViewsAvailabilityService);
	private readonly optionsService = inject(TaskViewsOptionsService);
	private readonly translate = inject(TranslateService);
	private readonly toastr = inject(ToastrService);
	private readonly route = inject(ActivatedRoute);
	private readonly router = inject(Router);
	private readonly destroyRef = inject(DestroyRef);

	protected readonly fm = formatMinutes;
	protected readonly links = {
		ledger: TIME_LEDGER_LINK,
		sprint: TASK_SPRINT_LINK,
		my: TASK_MY_LINK,
		gantt: TASK_GANTT_LINK,
		projects: PROJECTS_PORTFOLIO_LINK
	};
	protected readonly columns = SPRINT_COLUMNS;

	// ------------------------------------------------------------ who and where

	protected readonly scope = signal<TaskViewsUserScope | null>(null);
	protected readonly meId = signal<string | null>(null);
	protected readonly organizationName = signal('');
	private readonly currency = signal<string | null>(null);
	private readonly email = signal<string | null>(null);
	/** The reader's Gauzy role (SUPER_ADMIN, ADMIN, MANAGER, EMPLOYEE...). */
	protected readonly userRole = signal<string | null>(null);
	protected readonly firstName = signal('');
	private readonly override = toSignal(this.route.queryParamMap, { initialValue: null });
	private readonly rolePermissions = toSignal(
		(this.store.userRolePermissions$ as Observable<unknown> | undefined) ?? of(null),
		{ initialValue: null }
	);
	/** What the reader may see: the team's hours, amounts (as in Ewidencja czasu). */
	protected readonly access = computed(() => {
		this.rolePermissions();
		return ledgerAccess((permission) => {
			try {
				return this.store.hasPermission(permission as PermissionsEnum);
			} catch {
				return false;
			}
		});
	});
	/** The manager's view or the employee's: by the Gauzy role (see `gard-desk-managers.ts`). */
	protected readonly role = computed(() =>
		deskRole(
			{ role: this.userRole(), email: this.email() },
			{ override: this.override()?.get('widok') ?? null, team: this.access().team }
		)
	);
	protected readonly manager = computed(() => this.role() === 'manager');

	// ------------------------------------------------------------ what was read

	protected readonly loading = signal(false);
	protected readonly failed = signal(false);
	protected readonly now = signal(new Date());
	protected readonly entries = signal<LedgerEntry[]>([]);
	protected readonly people = signal<LedgerPerson[]>([]);
	protected readonly sprints = signal<IOrganizationSprint[]>([]);
	protected readonly summary = signal<IOrganizationSprintSummary | null>(null);
	/** Manager: the current sprint's tasks. Employee: the reader's tasks (every sprint). */
	protected readonly tasks = signal<ITask[]>([]);
	protected readonly projects = signal<DeskProjectInput[]>([]);
	private readonly options = signal(EMPTY_OPTIONS);
	private read = 0;
	/** The view and the rights the data was read for: another one (the permissions come late, a switch) reads again. */
	private readFor: string | null = null;

	// ------------------------------------------------------------ the sprint

	protected readonly sprint = computed(() => currentSprint(this.sprints()));
	protected readonly progress = computed(() => sprintProgress(this.sprint(), this.now()));
	private readonly columnOf = (task: ITask): SprintColumn => sprintColumnOf(task, this.options().status);
	/** The sprint's tasks: the manager's are read by sprint, the employee's are theirs in it. */
	protected readonly sprintTasks = computed(() => {
		const sprint = this.sprint();
		if (!sprint) return [];
		return this.manager() ? this.tasks() : this.tasks().filter((task) => task.organizationSprintId === sprint.id);
	});
	protected readonly breakdown = computed(() => sprintBreakdown(this.sprintTasks(), this.columnOf, this.now()));
	protected readonly sprintDates = computed(() => {
		const sprint = this.sprint();
		if (!sprint?.startDate || !sprint?.endDate) return '';
		return `${this.short(new Date(sprint.startDate))} – ${this.short(new Date(sprint.endDate))}.${new Date(sprint.endDate).getFullYear()}`;
	});
	protected readonly sprintEnd = computed(() => {
		const sprint = this.sprint();
		return sprint?.endDate ? this.dayLabel(dayKey(new Date(sprint.endDate))) : '';
	});
	/** The sprint's hours: planned (the plan per person, else the tasks' estimates) against worked, and where by now. */
	protected readonly sprintHours = computed(() => {
		const summary = this.summary();
		const sprint = this.sprint() as (IOrganizationSprint & { plannedHours?: Record<string, number> | null }) | null;
		const plan = planTotals(sprint?.plannedHours ?? null);
		const planned = plan.people ? plan.hours : (summary?.estimateSeconds ?? 0) / 3600;
		const worked = (summary?.workedSeconds ?? 0) / 3600;
		const elapsed = this.progress()?.elapsed ?? 0;
		return {
			read: !!summary,
			planned,
			worked,
			fromPlan: plan.people > 0,
			planPeople: plan.people,
			expected: planned * elapsed,
			elapsedPercent: Math.round(elapsed * 100)
		};
	});

	// ------------------------------------------------------------ the manager's figures

	/** The projects' names: the organization's projects (as the filters name them), then the ones read here. */
	private readonly projectNames = computed(() => {
		const names = new Map<string, string>();
		for (const option of this.options().project ?? []) {
			if (option.id) names.set(String(option.id), option.label);
			if (option.value) names.set(String(option.value), option.label);
		}
		for (const project of this.projects()) if (project.id && project.name) names.set(String(project.id), project.name);
		return names;
	});

	/** A project's name (an entry or a sum by project), '' without a project. */
	protected projectName(id: string | null | undefined, fallback?: string | null): string {
		return (id ? this.projectNames().get(String(id)) : null) || fallback || '';
	}

	/** When a running entry started: the time, with the day when it is not today (a Timer left running). */
	protected since(date: Date): string {
		return dayKey(date) === dayKey(this.now()) ? this.time(date) : `${this.dayLabel(dayKey(date))} ${this.time(date)}`;
	}

	protected readonly kpis = computed(() => deskKpis(this.entries(), this.now()));
	protected readonly working = computed(() => {
		const names = new Map(this.people().map((person) => [person.id, person.name]));
		const today = dayKey(this.now());
		return workingNow(this.entries().filter((entry) => entry.day === today || entry.running)).map(
			(entry, index) => ({
				entry,
				name: names.get(entry.employeeId) ?? this.translate.instant('TASK_VIEWS.DESK.SOMEONE'),
				color: AVATAR_COLORS[index % AVATAR_COLORS.length]
			})
		);
	});
	protected readonly alerts = computed(() =>
		deskAlerts({
			entries: this.entries(),
			people: this.people(),
			sprint: this.sprint() ? this.breakdown() : null,
			now: this.now()
		})
	);
	protected readonly urgentAlerts = computed(
		() => this.alerts().filter((alert) => alert.severity === 'high' && !alert.example).length
	);
	protected readonly risks = computed(() => riskProjects(this.projects(), this.now()));
	protected readonly week = computed(() => weekHours(this.entries(), this.people(), this.now()));
	protected readonly weekExpected = computed(() => expectedMinutes(this.now()).week);
	protected readonly weekLimit = DESK_WEEK_LIMIT_MIN;
	protected readonly weekShown = signal(14);
	/** The week's days with the team's hours (the manager) or the reader's (the employee), and the plan per day. */
	protected readonly days = computed(() => {
		const days = workdaysOfWeek(this.now());
		const minutes = minutesByDay(this.entries(), days);
		const today = dayKey(this.now());
		const progress = this.progress();
		const hours = this.sprintHours();
		// The team's plan per working day of the sprint (only from a plan per person).
		const planDay =
			this.manager() && hours.fromPlan && progress?.total ? (hours.planned * 60) / progress.total : null;
		const own = !this.manager() ? LEDGER_DAY_NORM_MIN : null;
		const line = planDay ?? own;
		const max = Math.max(1, ...minutes, line ?? 0, this.manager() ? 0 : 10 * 60);
		return days.map((day, index) => ({
			day,
			label: this.weekday(day),
			minutes: minutes[index],
			height: minutes[index] ? Math.max(6, (minutes[index] / max) * 100) : 2,
			today: day === today,
			future: day > today,
			long: !this.manager() && minutes[index] > 10 * 60,
			line: line !== null ? (line / max) * 100 : null
		}));
	});
	protected readonly cost = computed(() => deskCost(this.entries(), this.people(), this.now()));
	protected readonly costMax = computed(() => Math.max(1, ...this.cost().byProject.map((row) => row.cost)));
	/** The rates typed in the cost tile, by person, until saved. */
	protected readonly rateInputs = signal<Record<string, string>>({});
	protected readonly savingRate = signal<string | null>(null);
	/** Manager: each active person's newest screenshots from the Timer (this week), as the old dashboard showed them. */
	protected readonly shots = signal<{ id: string; name: string; color: string; last: Date | null; shots: DeskShot[] }[]>(
		[]
	);
	/** Manager: the team's apps and addresses this week (the Timer's, the API's top five). */
	protected readonly apps = signal<DeskApp[]>([]);
	protected readonly timerRead = signal(false);

	// ------------------------------------------------------------ the employee's figures

	protected readonly myEntries = computed(() => {
		const me = this.meId();
		return me ? this.entries().filter((entry) => entry.employeeId === me) : [];
	});
	protected readonly myToday = computed(() => {
		const today = dayKey(this.now());
		return this.myEntries()
			.filter((entry) => entry.day === today)
			.reduce((sum, entry) => sum + entry.minutes, 0);
	});
	protected readonly myWeek = computed(() => {
		const monday = dayKey(weekStart(this.now()));
		const today = dayKey(this.now());
		return this.myEntries()
			.filter((entry) => entry.day >= monday && entry.day <= today)
			.reduce((sum, entry) => sum + entry.minutes, 0);
	});
	protected readonly myRunning = computed(() => this.myEntries().find((entry) => entry.running) ?? null);
	protected readonly clock = signal('0:00:00');
	protected readonly untasked = computed(() => untaskedPrevious(this.myEntries(), this.now()));
	protected readonly myPlan = computed(() => {
		const me = this.meId();
		const sprint = this.sprint() as (IOrganizationSprint & { plannedHours?: Record<string, number> | null }) | null;
		const planned = me ? plannedHoursOf(sprint?.plannedHours ?? null, me) : 0;
		const seconds = me ? this.summary()?.workedSecondsByEmployee?.[me] : undefined;
		const fromSummary = seconds !== undefined;
		// Without the sprint's summary: the reader's own time within the sprint's dates.
		const sprintFrom = sprint?.startDate ? dayKey(new Date(sprint.startDate)) : null;
		const sprintTo = sprint?.endDate ? dayKey(new Date(sprint.endDate)) : null;
		const own =
			sprintFrom && sprintTo
				? this.myEntries()
						.filter((entry) => entry.day >= sprintFrom && entry.day <= sprintTo)
						.reduce((sum, e) => sum + e.minutes, 0) / 60
				: 0;
		const worked = fromSummary ? seconds! / 3600 : own;
		return { planned, worked, percent: planned ? Math.round((worked / planned) * 100) : null };
	});
	protected readonly taskScope = signal<'open' | 'all'>('open');
	protected readonly myTasks = computed(() => {
		const list = this.sprintTasks().map((task) => ({
			task,
			column: this.columnOf(task),
			reference: taskReferenceOf(task),
			due: task.dueDate ? this.dueLabel(task.dueDate) : null,
			overdue: !!task.dueDate && dayKey(new Date(task.dueDate)) < dayKey(this.now())
		}));
		const order: Record<SprintColumn, number> = {
			'in-progress': 0,
			assigned: 1,
			unassigned: 2,
			'ai-review': 3,
			completed: 4
		};
		return list
			.filter((row) => this.taskScope() === 'all' || row.column !== 'completed')
			.sort(
				(a, b) =>
					order[a.column] - order[b.column] || String(a.task.title).localeCompare(String(b.task.title), 'pl')
			);
	});
	protected readonly myDone = computed(
		() => this.sprintTasks().filter((task) => this.columnOf(task) === 'completed').length
	);
	protected readonly deadlines = computed(() =>
		upcomingDeadlines(this.tasks(), (task) => this.columnOf(task) === 'completed', this.now()).map(
			({ task, daysLeft }) => ({
				task,
				daysLeft,
				reference: taskReferenceOf(task),
				day: new Date(task.dueDate!).getDate(),
				weekday: this.weekday(dayKey(new Date(task.dueDate!)))
			})
		)
	);

	constructor() {
		effect(() => {
			const key = `${this.role()}|${this.access().team}|${this.access().money}`;
			untracked(() => {
				if (this.readFor !== null && this.readFor !== key && this.scope()) void this.loadAll();
			});
		});
	}

	ngOnInit(): void {
		this.availability.scope$
			.pipe(
				filter((scope): scope is TaskViewsUserScope => !!scope),
				takeUntilDestroyed(this.destroyRef)
			)
			.subscribe((scope) => {
				this.scope.set(scope);
				const user = this.store.user as {
					email?: string | null;
					firstName?: string | null;
					role?: { name?: string | null } | null;
					employee?: { id?: string } | null;
					employeeId?: string | null;
				} | null;
				const me = user?.employee?.id ?? user?.employeeId ?? null;
				this.meId.set(me ? String(me) : null);
				this.email.set(user?.email ?? null);
				this.userRole.set(user?.role?.name ?? null);
				this.firstName.set(user?.firstName ?? '');
				const organization = this.store.selectedOrganization as { name?: string; currency?: string } | null;
				this.organizationName.set(organization?.name ?? '');
				this.currency.set(organization?.currency ?? null);
				void this.loadAll();
				this.optionsService
					.options(scope)
					.pipe(takeUntilDestroyed(this.destroyRef))
					.subscribe((options) => this.options.set(options));
			});
		interval(REFRESH_MS)
			.pipe(takeUntilDestroyed(this.destroyRef))
			.subscribe(() => void this.loadEntries());
		interval(1000)
			.pipe(takeUntilDestroyed(this.destroyRef))
			.subscribe(() => this.tick());
	}

	// ------------------------------------------------------------ reading

	private base(): { organizationId: string; tenantId?: string } {
		const scope = this.scope()!;
		return { organizationId: scope.organizationId, ...(scope.tenantId ? { tenantId: scope.tenantId } : {}) };
	}

	/** Everything once the scope (or the view) is known. */
	protected async loadAll(): Promise<void> {
		if (!this.scope()) return;
		const read = ++this.read;
		this.readFor = `${this.role()}|${this.access().team}|${this.access().money}`;
		this.loading.set(true);
		this.failed.set(false);
		this.now.set(new Date());
		try {
			await Promise.all([this.loadPeople(), this.loadSprints()]);
			if (read !== this.read) return;
			await Promise.all([
				this.loadEntries(),
				this.loadTasks(read),
				this.loadSummary(),
				this.manager() ? this.loadProjects() : null
			]);
			if (read === this.read) void this.loadTimer(read);
		} catch {
			if (read === this.read) this.failed.set(true);
		} finally {
			if (read === this.read) this.loading.set(false);
		}
	}

	/** The time logs since the month began (at least the last two weeks): the employee's own only. */
	private async loadEntries(): Promise<void> {
		if (!this.scope()) return;
		const now = new Date();
		this.now.set(now);
		const monthStart = new Date(now.getFullYear(), now.getMonth(), 1);
		const back = addDays(now, -RECENT_DAYS);
		const from = dayKey(monthStart < back ? monthStart : back);
		const me = this.meId();
		const own = !this.manager() || !this.access().team;
		const request = {
			...this.base(),
			...apiRange({ from, to: dayKey(now) }),
			...(own && me ? { employeeIds: [me] } : {})
		} as unknown as IGetTimeLogInput;
		const logs = await this.timesheets.getTimeLogs(request, ['timeSlots'] as never[]);
		this.entries.set(entriesOfLogs((logs ?? []) as unknown as LedgerTimeLog[], new Date()));
		this.tick();
	}

	/** The organization's people (names; with amounts, their rates), as Ewidencja czasu reads them. */
	private async loadPeople(): Promise<void> {
		const base = this.base();
		const access = this.access();
		type Raw = Parameters<typeof personName>[0] & {
			id?: string;
			billRateValue?: number | string | null;
			billRateCurrency?: string | null;
		};
		const map = (items: Raw[]) =>
			items
				.filter((item) => !!item?.id)
				.map((item): LedgerPerson => ({
					id: String(item.id),
					name: personName(item) || String(item.id),
					...(access.money
						? {
								rate: item.billRateValue == null ? null : Number(item.billRateValue) || null,
								currency: item.billRateCurrency ?? this.currency()
							}
						: {})
				}))
				.sort((a, b) => a.name.localeCompare(b.name, 'pl'));
		try {
			if (access.money) {
				const answer = await firstValueFrom(
					this.http.get<IPagination<Raw>>(`${API_PREFIX}/employee`, {
						params: toParams({ where: { ...base }, relations: ['user'] })
					})
				);
				this.people.set(map(answer?.items ?? []));
				return;
			}
			if (access.team) {
				const answer = await firstValueFrom(
					this.http.get<IPagination<Raw>>(`${API_PREFIX}/employee/members`, {
						params: new HttpParams({ fromObject: base as Record<string, string> })
					})
				);
				this.people.set(map(answer?.items ?? []));
				return;
			}
		} catch {
			// Below: the reader alone.
		}
		const me = this.meId();
		const user = this.store.user as { firstName?: string; lastName?: string; name?: string } | null;
		this.people.set(
			me
				? [
						{
							id: me,
							name:
								personName({ user: user ?? null } as never) ||
								this.translate.instant('TASK_VIEWS.MY.ME')
						}
					]
				: []
		);
	}

	private async loadSprints(): Promise<void> {
		try {
			const params = new HttpParams().set('data', JSON.stringify({ findInput: this.base() }));
			const answer = await firstValueFrom(
				this.http.get<IPagination<IOrganizationSprint> | IOrganizationSprint[]>(
					`${API_PREFIX}/organization-sprint`,
					{ params }
				)
			);
			this.sprints.set(datedSprints(Array.isArray(answer) ? answer : (answer?.items ?? [])));
		} catch {
			this.sprints.set([]);
		}
	}

	/** The current sprint's tasks and hours (the sprint's summary, as Sprint reads it). */
	private async loadSummary(): Promise<void> {
		const sprint = this.sprint();
		this.summary.set(null);
		if (!sprint?.id) return;
		try {
			this.summary.set(
				await firstValueFrom(
					this.http.get<IOrganizationSprintSummary>(
						`${API_PREFIX}/organization-sprint/${sprint.id}/summary`,
						{
							params: new HttpParams().set('organizationId', this.scope()!.organizationId)
						}
					)
				)
			);
		} catch {
			// The tiles show the tasks without the hours.
		}
	}

	/** Manager: the current sprint's tasks. Employee: their own tasks of every sprint (at most {@link MY_TASKS_MAX}). */
	private async loadTasks(read: number): Promise<void> {
		const scope = this.base();
		const sprint = this.sprint();
		const me = this.meId();
		const manager = this.manager();
		if ((manager && !sprint) || (!manager && !me)) {
			this.tasks.set([]);
			return;
		}
		const tasks: ITask[] = [];
		try {
			// The tasks' pagination counts its pages from 1 (`skip` is the page, not a row offset).
			for (let page = 1; ; page++) {
				let params = new HttpParams()
					.set('where[organizationId]', scope.organizationId)
					.set('take', TASK_PAGE)
					.set('skip', page);
				params = manager
					? params.set('where[organizationSprintId]', String(sprint!.id))
					: params.append('filters[members][]', me!);
				if (scope.tenantId) params = params.set('where[tenantId]', scope.tenantId);
				for (const relation of TASK_VIEWS_RELATIONS) params = params.append('relations[]', relation);
				const answer = await firstValueFrom(
					this.http.get<IPagination<ITask>>(`${API_PREFIX}/tasks/pagination`, { params })
				);
				const items = answer?.items ?? [];
				tasks.push(...items);
				if (!items.length || tasks.length >= (answer?.total ?? 0)) break;
				if (!manager && tasks.length >= MY_TASKS_MAX) break;
			}
		} catch {
			// The tiles show what was read.
		}
		if (read === this.read) this.tasks.set(tasks);
	}

	/**
	 * Manager: the Timer's newest screenshots per person and the team's apps and addresses since Monday, through the
	 * statistics the old Gauzy dashboard reads (`timesheet/statistics/time-slots` per person, `.../activities`).
	 */
	private async loadTimer(read: number): Promise<void> {
		if (!this.manager() || !this.access().team) {
			this.shots.set([]);
			this.apps.set([]);
			this.timerRead.set(false);
			return;
		}
		const now = new Date();
		const monday = weekStart(now);
		const utc = (date: Date) => date.toISOString().slice(0, 19).replace('T', ' ');
		const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
		const range = { ...this.base(), startDate: utc(monday), endDate: utc(now), timeZone } as Record<string, unknown>;
		const names = new Map(this.people().map((person) => [person.id, person.name]));
		const ids = shotPeople(this.entries(), dayKey(monday));
		const [people, activities] = await Promise.all([
			Promise.all(
				ids.map(async (id, index) => {
					try {
						const answer = await this.statistics.getTimeSlots({ ...range, employeeIds: [id] } as never);
						const row = (answer ?? []).find((item) => String(item?.id) === id) ?? answer?.[0];
						const slots = (row?.timeSlots ?? []) as unknown as DeskSlotInput[];
						return {
							id,
							name: names.get(id) ?? (row?.user?.name || this.translate.instant('TASK_VIEWS.DESK.SOMEONE')),
							color: AVATAR_COLORS[index % AVATAR_COLORS.length],
							last: row?.startedAt ? new Date(row.startedAt) : null,
							shots: deskShots(slots)
						};
					} catch {
						return null;
					}
				})
			),
			this.statistics.getActivities(range as never).catch(() => null)
		]);
		if (read !== this.read) return;
		this.shots.set(people.filter((person): person is NonNullable<typeof person> => !!person && person.shots.length > 0));
		this.apps.set(deskApps(activities as never));
		this.timerRead.set(true);
	}

	/** The organization's projects (their end dates), as Projekty reads them. */
	private async loadProjects(): Promise<void> {
		try {
			let params = new HttpParams().set('where[organizationId]', this.base().organizationId);
			if (this.base().tenantId) params = params.set('where[tenantId]', this.base().tenantId!);
			params = params.append('relations[]', 'organizationContact');
			const answer = await firstValueFrom(
				this.http.get<IPagination<DeskProjectInput> | DeskProjectInput[]>(
					`${API_PREFIX}/organization-projects`,
					{ params }
				)
			);
			this.projects.set(Array.isArray(answer) ? answer : (answer?.items ?? []));
		} catch {
			this.projects.set([]);
		}
	}

	// ------------------------------------------------------------ actions

	/** The other view, for a reader who may see the team (a preview: the managers' list decides the default). */
	protected switchView(view: 'kierownik' | 'pracownik'): void {
		// The view changes with the address; the data is read again for it (see the constructor).
		void this.router.navigate([], {
			relativeTo: this.route,
			queryParams: { widok: view },
			queryParamsHandling: 'merge'
		});
	}

	protected openTask(task: ITask): void {
		if (task?.id) void this.router.navigate([TASK_PAGE_LINK, task.id]);
	}

	protected setRateInput(id: string, value: string): void {
		this.rateInputs.update((inputs) => ({ ...inputs, [id]: value }));
	}

	/** Saves a person's rate through Gauzy's own employee update (the rate Ewidencja czasu prices the hours at). */
	protected async saveRate(id: string): Promise<void> {
		const rate = parseRate(this.rateInputs()[id]);
		if (rate === null) {
			this.toastr.warning(this.translate.instant('TASK_VIEWS.DESK.COST.RATE_INVALID'));
			return;
		}
		this.savingRate.set(id);
		try {
			await firstValueFrom(
				this.http.put(`${API_PREFIX}/employee/${id}`, {
					...this.base(),
					billRateValue: rate,
					billRateCurrency: this.currency() ?? 'PLN'
				})
			);
			this.people.update((people) =>
				people.map((person) => (person.id === id ? { ...person, rate, currency: this.currency() } : person))
			);
			this.rateInputs.update((inputs) => {
				const next = { ...inputs };
				delete next[id];
				return next;
			});
			this.toastr.success(this.translate.instant('TASK_VIEWS.DESK.COST.RATE_SAVED'));
		} catch {
			this.toastr.danger(this.translate.instant('TASK_VIEWS.DESK.COST.RATE_FAILED'));
		} finally {
			this.savingRate.set(null);
		}
	}

	// ------------------------------------------------------------ formatting

	protected money(value: number): string {
		return formatMoney(value, this.currency());
	}

	protected percent(value: number, of: number): number {
		return of > 0 ? Math.max(0, Math.min(100, (value / of) * 100)) : 0;
	}

	protected hours(hours: number): string {
		return formatMinutes(hours * 60);
	}

	protected initials(name: string): string {
		return name
			.split(/\s+/)
			.filter(Boolean)
			.map((word) => word[0])
			.join('')
			.slice(0, 2)
			.toUpperCase();
	}

	protected time(date: Date): string {
		return `${date.getHours()}:${String(date.getMinutes()).padStart(2, '0')}`;
	}

	private short(date: Date): string {
		return `${date.getDate()}.${String(date.getMonth() + 1).padStart(2, '0')}`;
	}

	protected weekday(day: string): string {
		return this.translate.instant(`TASK_VIEWS.DESK.WEEKDAYS.${fromDayKey(day).getDay()}`);
	}

	/** `pt 18.12` */
	protected dayLabel(day: string): string {
		return `${this.weekday(day)} ${this.short(fromDayKey(day))}`;
	}

	protected todayLabel(): string {
		const now = this.now();
		return `${this.translate.instant(`TASK_VIEWS.DESK.WEEKDAYS_LONG.${now.getDay()}`)}, ${this.short(now)}.${now.getFullYear()}`;
	}

	private dueLabel(due: string | Date): string {
		const day = dayKey(new Date(due));
		const today = dayKey(this.now());
		if (day === today) return this.translate.instant('TASK_VIEWS.DESK.TODAY');
		if (day === dayKey(addDays(this.now(), 1))) return this.translate.instant('TASK_VIEWS.DESK.TOMORROW');
		return this.dayLabel(day);
	}

	private tick(): void {
		const running = this.myRunning();
		if (!running) {
			this.clock.set('0:00:00');
			return;
		}
		const seconds = Math.max(0, Math.floor((Date.now() - running.start.getTime()) / 1000));
		this.clock.set(
			`${Math.floor(seconds / 3600)}:${String(Math.floor(seconds / 60) % 60).padStart(2, '0')}:${String(seconds % 60).padStart(2, '0')}`
		);
	}
}
