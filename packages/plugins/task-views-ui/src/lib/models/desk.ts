/**
 * [GARD] Pulpit (the start page): the figures of the manager's and the employee's view, from what the other GARD pages
 * already read (the time logs, the current sprint and its summary, the tasks, the projects). Everything here is pure
 * (no Angular, no HTTP), so the sums, the alerts and who sees which view are tested alone.
 *
 * Days are the reader's local days (`YYYY-MM-DD`); durations are minutes. Money is computed only when the reader may
 * see it: without it no figure built here carries an amount.
 */
import { GARD_DESK_EXTRA_MANAGER_EMAILS, GARD_DESK_MANAGER_ROLES } from '../gard-desk-managers';
import { SprintColumn, SPRINT_COLUMNS } from './current-sprint';
import {
	addDays,
	costOf,
	dayKey,
	fromDayKey,
	isWeekend,
	LEDGER_DAY_NORM_MIN,
	LEDGER_LONG_DAY_MIN,
	LedgerEntry,
	LedgerPerson,
	weekStart
} from './time-ledger';

/** A person's working week (the office has no weekly limit in Gauzy: 5 × 8 h). */
export const DESK_WEEK_LIMIT_MIN = 5 * LEDGER_DAY_NORM_MIN;
/** Today's activity below this is an alert (%), as the prototype agreed on 17.12. */
export const DESK_LOW_ACTIVITY = 20;
/** Tracked time today before low activity is judged (a few minutes do not raise it). */
export const DESK_LOW_ACTIVITY_MIN_MINUTES = 30;
/** How far ahead a project's end date counts as a deadline risk (days). */
export const DESK_RISK_HORIZON_DAYS = 28;
/** The working day starts at 8:00: the hours expected today grow from then. */
export const DESK_DAY_START_HOUR = 8;

// ---------------------------------------------------------------- who sees which view

export type DeskRole = 'manager' | 'employee';

/**
 * The view the reader gets: the manager's for a Gauzy role of {@link GARD_DESK_MANAGER_ROLES} (the owner and the
 * managers: SUPER_ADMIN, ADMIN, MANAGER) or an e-mail of {@link GARD_DESK_EXTRA_MANAGER_EMAILS}, else the employee's.
 * A reader who may see the team's hours can preview either one (`?widok=kierownik|pracownik`).
 */
export function deskRole(
	reader: { role?: string | null; email?: string | null } | null | undefined,
	options: { override?: string | null; team?: boolean; roles?: readonly string[]; emails?: readonly string[] } = {}
): DeskRole {
	const override = String(options.override ?? '').toLowerCase();
	if (options.team && (override === 'kierownik' || override === 'manager')) return 'manager';
	if (options.team && (override === 'pracownik' || override === 'employee')) return 'employee';
	const role = String(reader?.role ?? '')
		.trim()
		.toUpperCase();
	const roles = (options.roles ?? GARD_DESK_MANAGER_ROLES).map((r) => r.trim().toUpperCase());
	if (role && roles.includes(role)) return 'manager';
	const email = String(reader?.email ?? '')
		.trim()
		.toLowerCase();
	const emails = (options.emails ?? GARD_DESK_EXTRA_MANAGER_EMAILS).map((m) => m.trim().toLowerCase());
	return email && emails.includes(email) ? 'manager' : 'employee';
}

// ---------------------------------------------------------------- working days and expectations

/** Monday to Friday of the date's week. */
export function workdaysOfWeek(now: Date): string[] {
	const monday = weekStart(now);
	return [0, 1, 2, 3, 4].map((offset) => dayKey(addDays(monday, offset)));
}

/** The working day before today (Friday on a Monday). */
export function previousWorkday(now: Date): string {
	let day = addDays(now, -1);
	while (isWeekend(dayKey(day))) day = addDays(day, -1);
	return dayKey(day);
}

/** The minutes of work expected of one person by now: today from 8:00 (at most 8 h), and the week until now. */
export function expectedMinutes(now: Date): { today: number; week: number } {
	const todayKey = dayKey(now);
	const sinceStart = (now.getHours() - DESK_DAY_START_HOUR) * 60 + now.getMinutes();
	const today = isWeekend(todayKey) ? 0 : Math.max(0, Math.min(LEDGER_DAY_NORM_MIN, sinceStart));
	const before = workdaysOfWeek(now).filter((day) => day < todayKey).length;
	return { today, week: before * LEDGER_DAY_NORM_MIN + today };
}

/** Working days from `from` to `to`, both included. */
export function workdaysBetween(from: Date, to: Date): string[] {
	const days: string[] = [];
	const end = dayKey(to);
	for (
		let day = new Date(from.getFullYear(), from.getMonth(), from.getDate());
		dayKey(day) <= end;
		day = addDays(day, 1)
	) {
		if (!isWeekend(dayKey(day))) days.push(dayKey(day));
		if (days.length > 400) break;
	}
	return days;
}

/** A sprint's working days, how many are left (today included) and the share of it gone by now (0–1). */
export function sprintProgress(
	sprint: { startDate?: string | Date | null; endDate?: string | Date | null } | null,
	now: Date
): { total: number; left: number; elapsed: number } | null {
	if (!sprint?.startDate || !sprint?.endDate) return null;
	const days = workdaysBetween(new Date(sprint.startDate), new Date(sprint.endDate));
	if (!days.length) return null;
	const today = dayKey(now);
	const left = days.filter((day) => day >= today).length;
	const done = days.filter((day) => day < today).length;
	const todayShare = days.includes(today) ? expectedMinutes(now).today / LEDGER_DAY_NORM_MIN : 0;
	return { total: days.length, left, elapsed: Math.min(1, (done + todayShare) / days.length) };
}

// ---------------------------------------------------------------- hours

/** The minutes of each of the given days (every person in the entries). */
export function minutesByDay(entries: readonly LedgerEntry[], days: readonly string[]): number[] {
	return days.map((day) =>
		entries.filter((entry) => entry.day === day).reduce((sum, entry) => sum + entry.minutes, 0)
	);
}

/** The time-weighted activity of the entries (%), null when none has activity. */
export function activityOf(entries: readonly LedgerEntry[]): number | null {
	let weight = 0;
	let sum = 0;
	for (const entry of entries) {
		if (entry.activity === null) continue;
		weight += entry.minutes;
		sum += entry.activity * entry.minutes;
	}
	return weight > 0 ? Math.round(sum / weight) : null;
}

export interface DeskKpis {
	todayMinutes: number;
	/** The team's minutes expected by now today: each person who logs time × the day so far. */
	todayExpected: number;
	weekMinutes: number;
	weekExpected: number;
	/** Today's activity (%), null without tracked time. */
	activity: number | null;
	/** Projects with time today. */
	projectsToday: number;
	/** People with time this week (who the expectations count). */
	people: number;
}

/** The figures above the manager's tiles. */
export function deskKpis(entries: readonly LedgerEntry[], now: Date): DeskKpis {
	const today = dayKey(now);
	const monday = dayKey(weekStart(now));
	const week = entries.filter((entry) => entry.day >= monday && entry.day <= today);
	const todays = week.filter((entry) => entry.day === today);
	const people = new Set(week.map((entry) => entry.employeeId)).size;
	const expected = expectedMinutes(now);
	return {
		todayMinutes: todays.reduce((sum, entry) => sum + entry.minutes, 0),
		todayExpected: people * expected.today,
		weekMinutes: week.reduce((sum, entry) => sum + entry.minutes, 0),
		weekExpected: people * expected.week,
		activity: activityOf(todays),
		projectsToday: new Set(todays.map((entry) => entry.projectId).filter(Boolean)).size,
		people
	};
}

export interface WeekHoursRow {
	id: string;
	name: string;
	minutes: number;
	/** The longest day this week, when above 10 h. */
	longDay: { day: string; minutes: number } | null;
	/** No entry on the previous working day (this week). */
	missedPrevious: boolean;
}

/** Each person's hours this week, most first; people who log time but have none this week come last with 0. */
export function weekHours(entries: readonly LedgerEntry[], people: readonly LedgerPerson[], now: Date): WeekHoursRow[] {
	const today = dayKey(now);
	const monday = dayKey(weekStart(now));
	const previous = previousWorkday(now);
	const names = new Map(people.map((person) => [person.id, person.name]));
	const ids = new Set(entries.map((entry) => entry.employeeId));
	const rows: WeekHoursRow[] = [];
	for (const id of ids) {
		const own = entries.filter((entry) => entry.employeeId === id);
		const week = own.filter((entry) => entry.day >= monday && entry.day <= today);
		const perDay = new Map<string, number>();
		for (const entry of week) perDay.set(entry.day, (perDay.get(entry.day) ?? 0) + entry.minutes);
		const longest = [...perDay.entries()].sort((a, b) => b[1] - a[1])[0];
		rows.push({
			id,
			name: names.get(id) ?? id,
			minutes: week.reduce((sum, entry) => sum + entry.minutes, 0),
			longDay: longest && longest[1] > LEDGER_LONG_DAY_MIN ? { day: longest[0], minutes: longest[1] } : null,
			missedPrevious: previous >= monday && !own.some((entry) => entry.day === previous)
		});
	}
	return rows.sort((a, b) => b.minutes - a.minutes || a.name.localeCompare(b.name, 'pl'));
}

// ---------------------------------------------------------------- the sprint

/** The fields of a task the desk reads (`ITask`, loosely typed). */
export interface DeskTask {
	id?: string | null;
	title?: string | null;
	dueDate?: string | Date | null;
	estimate?: number | null;
	organizationSprintId?: string | null;
	members?: { id?: string | null }[] | null;
}

export interface SprintBreakdown {
	counts: Record<SprintColumn, number>;
	total: number;
	done: number;
	open: number;
	noOwner: number;
	noEstimate: number;
	overdue: number;
}

/** How the sprint's tasks stand: by the board's columns, and the gaps a manager closes before the sprint ends. */
export function sprintBreakdown<T extends DeskTask>(
	tasks: readonly T[],
	columnOf: (task: T) => SprintColumn,
	now: Date
): SprintBreakdown {
	const counts = Object.fromEntries(SPRINT_COLUMNS.map((column) => [column, 0])) as Record<SprintColumn, number>;
	let noOwner = 0;
	let noEstimate = 0;
	let overdue = 0;
	for (const task of tasks) {
		const column = columnOf(task);
		counts[column]++;
		if (column === 'completed') continue;
		if (!(task.members ?? []).length) noOwner++;
		if (!(Number(task.estimate) > 0)) noEstimate++;
		if (isOverdue(task, now)) overdue++;
	}
	const done = counts.completed;
	return { counts, total: tasks.length, done, open: tasks.length - done, noOwner, noEstimate, overdue };
}

/** A task whose due date is before today. */
export function isOverdue(task: DeskTask, now: Date): boolean {
	if (!task.dueDate) return false;
	const due = new Date(task.dueDate);
	return !isNaN(due.getTime()) && dayKey(due) < dayKey(now);
}

/** Days from today to a date (negative: past it). */
export function daysUntil(date: string | Date, now: Date): number {
	const day = fromDayKey(dayKey(new Date(date)));
	const today = fromDayKey(dayKey(now));
	return Math.round((day.getTime() - today.getTime()) / 86_400_000);
}

// ---------------------------------------------------------------- alerts

export type DeskAlertKind = 'missing' | 'long' | 'low-activity' | 'overdue' | 'no-owner' | 'old-timer';

export interface DeskAlert {
	kind: DeskAlertKind;
	/** high: red, medium: amber, info: violet. */
	severity: 'high' | 'medium' | 'info';
	count: number;
	/** The people it is about (names), at most a few. */
	names: string[];
	/** The day it is about (missing: the previous working day; long: the longest day). */
	day?: string;
	minutes?: number;
	/** Made up for the mock-up (Gauzy has no such data yet). */
	example?: boolean;
}

/**
 * The manager's alerts, with the thresholds of the prototype (17.12):
 * - missing: who logs time (in the entries given) but has no entry on the previous working day;
 * - long: a day above 10 h this week (or a timer running for more than 10 h);
 * - low-activity: today's activity below 20 % (with at least half an hour tracked);
 * - overdue: open tasks of the sprint past their due date;
 * - no-owner: open tasks of the sprint without a person;
 * - old-timer: an example only (Gauzy does not keep the Timer's version where the web app can read it).
 */
export function deskAlerts(input: {
	entries: readonly LedgerEntry[];
	people: readonly LedgerPerson[];
	sprint?: SprintBreakdown | null;
	now: Date;
}): DeskAlert[] {
	const { entries, people, now } = input;
	const names = new Map(people.map((person) => [person.id, person.name]));
	const nameOf = (id: string) => names.get(id) ?? id;
	const today = dayKey(now);
	const monday = dayKey(weekStart(now));
	const previous = previousWorkday(now);
	const alerts: DeskAlert[] = [];
	const ids = [...new Set(entries.map((entry) => entry.employeeId))];

	const missing = ids.filter((id) => !entries.some((entry) => entry.employeeId === id && entry.day === previous));
	if (missing.length) {
		alerts.push({
			kind: 'missing',
			severity: 'high',
			count: missing.length,
			names: missing.map(nameOf).sort(),
			day: previous
		});
	}

	const long: { id: string; day: string; minutes: number }[] = [];
	for (const id of ids) {
		const perDay = new Map<string, number>();
		for (const entry of entries) {
			if (entry.employeeId === id && entry.day >= monday && entry.day <= today) {
				perDay.set(entry.day, (perDay.get(entry.day) ?? 0) + entry.minutes);
			}
		}
		const running = entries.find(
			(entry) => entry.employeeId === id && entry.running && entry.minutes > LEDGER_LONG_DAY_MIN
		);
		const days = [...perDay.entries()].filter(([, minutes]) => minutes > LEDGER_LONG_DAY_MIN);
		if (running && !days.some(([day]) => day === running.day)) days.push([running.day, running.minutes]);
		for (const [day, minutes] of days) long.push({ id, day, minutes });
	}
	if (long.length) {
		const worst = [...long].sort((a, b) => b.minutes - a.minutes)[0];
		alerts.push({
			kind: 'long',
			severity: 'high',
			count: long.length,
			names: [...new Set(long.map((item) => nameOf(item.id)))].sort(),
			day: worst.day,
			minutes: worst.minutes
		});
	}

	const low = ids
		.map((id) => {
			const todays = entries.filter(
				(entry) => entry.employeeId === id && entry.day === today && entry.activity !== null
			);
			const tracked = todays.reduce((sum, entry) => sum + entry.minutes, 0);
			const percent = activityOf(todays);
			return { id, tracked, percent };
		})
		.filter(
			(item) =>
				item.tracked >= DESK_LOW_ACTIVITY_MIN_MINUTES &&
				item.percent !== null &&
				item.percent < DESK_LOW_ACTIVITY
		);
	if (low.length) {
		alerts.push({
			kind: 'low-activity',
			severity: 'medium',
			count: low.length,
			names: low.map((item) => `${nameOf(item.id)} ${item.percent}%`).sort()
		});
	}

	if (input.sprint?.overdue) {
		alerts.push({ kind: 'overdue', severity: 'medium', count: input.sprint.overdue, names: [] });
	}
	if (input.sprint?.noOwner) {
		alerts.push({ kind: 'no-owner', severity: 'info', count: input.sprint.noOwner, names: [] });
	}
	alerts.push({ kind: 'old-timer', severity: 'info', count: 2, names: [], example: true });
	return alerts;
}

// ---------------------------------------------------------------- projects with a deadline

export interface DeskProjectInput {
	id?: string | null;
	name?: string | null;
	status?: string | null;
	isArchived?: boolean | null;
	endDate?: string | Date | null;
	organizationContact?: { name?: string | null } | null;
}

export interface RiskProject {
	id: string;
	name: string;
	client: string | null;
	end: string;
	daysLeft: number;
	overdue: boolean;
	/** red: past it or within a week; amber: within the horizon. */
	level: 'bad' | 'warn';
}

const CLOSED_PROJECT = new Set(['completed', 'cancelled', 'archived']);

/** Open projects past their end date or ending within {@link DESK_RISK_HORIZON_DAYS}, the nearest first. */
export function riskProjects(projects: readonly DeskProjectInput[], now: Date, limit = 6): RiskProject[] {
	return projects
		.filter((project) => !!project.id && !!project.endDate && !project.isArchived)
		.filter((project) => !CLOSED_PROJECT.has(String(project.status ?? '').toLowerCase()))
		.map((project) => {
			const daysLeft = daysUntil(project.endDate!, now);
			return {
				id: String(project.id),
				name: String(project.name ?? ''),
				client: project.organizationContact?.name ?? null,
				end: dayKey(new Date(project.endDate!)),
				daysLeft,
				overdue: daysLeft < 0,
				level: (daysLeft < 7 ? 'bad' : 'warn') as RiskProject['level']
			};
		})
		.filter((project) => project.daysLeft <= DESK_RISK_HORIZON_DAYS)
		.sort((a, b) => a.daysLeft - b.daysLeft)
		.slice(0, limit);
}

// ---------------------------------------------------------------- labour cost

export interface DeskCost {
	week: number;
	month: number;
	byProject: { id: string; name: string; cost: number }[];
	/** People with time this month and no rate (their hours cost 0 here). */
	missingRates: { id: string; name: string; minutes: number }[];
	/** People with time this month. */
	people: number;
}

/** Labour cost of this week and this month (hours × the log's or the person's rate), by project, and who has no rate. */
export function deskCost(entries: readonly LedgerEntry[], people: readonly LedgerPerson[], now: Date): DeskCost {
	const byId = new Map(people.map((person) => [person.id, person]));
	const today = dayKey(now);
	const monday = dayKey(weekStart(now));
	const first = dayKey(new Date(now.getFullYear(), now.getMonth(), 1));
	const month = entries.filter((entry) => entry.day >= first && entry.day <= today);
	const cost = (entry: LedgerEntry) => costOf(entry, byId.get(entry.employeeId));
	const projects = new Map<string, { id: string; name: string; cost: number }>();
	for (const entry of month) {
		const id = entry.projectId ?? '';
		const row = projects.get(id) ?? { id, name: entry.projectName ?? '', cost: 0 };
		row.cost += cost(entry);
		projects.set(id, row);
	}
	const minutes = new Map<string, number>();
	for (const entry of month) minutes.set(entry.employeeId, (minutes.get(entry.employeeId) ?? 0) + entry.minutes);
	const missingRates = [...minutes.entries()]
		.filter(([id]) => {
			const person = byId.get(id);
			const logged = month.some((entry) => entry.employeeId === id && (entry.rate ?? 0) > 0);
			return !(person?.rate && person.rate > 0) && !logged;
		})
		.map(([id, m]) => ({ id, name: byId.get(id)?.name ?? id, minutes: m }))
		.sort((a, b) => b.minutes - a.minutes);
	return {
		week: month.filter((entry) => entry.day >= monday).reduce((sum, entry) => sum + cost(entry), 0),
		month: month.reduce((sum, entry) => sum + cost(entry), 0),
		byProject: [...projects.values()]
			.filter((row) => row.cost > 0)
			.sort((a, b) => b.cost - a.cost)
			.slice(0, 5),
		missingRates,
		people: minutes.size
	};
}

/** A rate as typed (`86`, `86,50`): a positive number, else null. */
export function parseRate(text: string | null | undefined): number | null {
	const n = parseFloat(
		String(text ?? '')
			.trim()
			.replace(/\s/g, '')
			.replace(',', '.')
	);
	return Number.isFinite(n) && n > 0 && n < 100_000 ? Math.round(n * 100) / 100 : null;
}

// ---------------------------------------------------------------- the employee's day

/** The reader's entries of the previous working day without a task (count and minutes). */
export function untaskedPrevious(entries: readonly LedgerEntry[], now: Date): { count: number; minutes: number } {
	const previous = previousWorkday(now);
	const list = entries.filter((entry) => entry.day === previous && !entry.taskId);
	return { count: list.length, minutes: list.reduce((sum, entry) => sum + entry.minutes, 0) };
}

/** The reader's dated open tasks, the most urgent first (past due first). */
export function upcomingDeadlines<T extends DeskTask>(
	tasks: readonly T[],
	isDone: (task: T) => boolean,
	now: Date,
	limit = 6
): { task: T; daysLeft: number }[] {
	return tasks
		.filter((task) => !!task.dueDate && !isDone(task))
		.map((task) => ({ task, daysLeft: daysUntil(task.dueDate!, now) }))
		.sort((a, b) => a.daysLeft - b.daysLeft)
		.slice(0, limit);
}

// ---------------------------------------------------------------- the Timer's screenshots and apps (the manager)

/** The most people whose last screenshots the manager's desk reads (one request each). */
export const DESK_SHOT_PEOPLE = 8;
/** Screenshots shown per person. */
export const DESK_SHOTS_PER_PERSON = 4;

/** A time slot as `timesheet/statistics/time-slots` returns it (only what the desk reads). */
export interface DeskSlotInput {
	id?: string;
	startedAt?: string | Date | null;
	/** Seconds of keyboard and mouse activity in the slot (not a percent). */
	overall?: number | null;
	/** The slot's tracked seconds (600 for a full slot). */
	duration?: number | null;
	/** The activity in percent, when the API computed it. */
	percentage?: number | null;
	screenshots?: { id?: string; thumbUrl?: string | null; fullUrl?: string | null; recordedAt?: string | Date | null }[] | null;
}

export interface DeskShot {
	id: string;
	thumb: string;
	full: string;
	at: Date;
	/** The slot's activity (keyboard and mouse), %. */
	activity: number | null;
}

/**
 * The people to read the screenshots of: who tracked time since `from` (a day key), the latest start first, at most
 * {@link DESK_SHOT_PEOPLE}.
 */
export function shotPeople(entries: readonly LedgerEntry[], from: string, max = DESK_SHOT_PEOPLE): string[] {
	const latest = new Map<string, number>();
	for (const entry of entries) {
		if (entry.day < from) continue;
		const at = entry.start.getTime();
		if (at > (latest.get(entry.employeeId) ?? -Infinity)) latest.set(entry.employeeId, at);
	}
	return [...latest.entries()]
		.sort((a, b) => b[1] - a[1])
		.slice(0, max)
		.map(([id]) => id);
}

/** A slot's activity in percent (0–100): the API's percentage, else its active seconds over its tracked ones. */
export function slotActivity(slot: DeskSlotInput): number | null {
	let percent: number | null = null;
	if (slot?.percentage != null && !isNaN(Number(slot.percentage))) percent = Number(slot.percentage);
	else if (slot?.overall != null && !isNaN(Number(slot.overall))) {
		const duration = Number(slot.duration) > 0 ? Number(slot.duration) : 600;
		percent = (Number(slot.overall) / duration) * 100;
	}
	return percent === null ? null : Math.max(0, Math.min(100, Math.round(percent)));
}

/** A person's newest screenshots from their time slots (the slots' order does not matter), at most `max`. */
export function deskShots(slots: readonly DeskSlotInput[] | null | undefined, max = DESK_SHOTS_PER_PERSON): DeskShot[] {
	const shots: DeskShot[] = [];
	const seen = new Set<string>();
	for (const slot of slots ?? []) {
		for (const shot of slot?.screenshots ?? []) {
			const thumb = shot?.thumbUrl || shot?.fullUrl;
			if (!thumb) continue;
			const id = String(shot.id ?? thumb);
			if (seen.has(id)) continue;
			seen.add(id);
			const at = new Date((shot.recordedAt ?? slot.startedAt) as string | Date);
			shots.push({
				id,
				thumb,
				full: shot.fullUrl || thumb,
				at: isNaN(at.getTime()) ? new Date(0) : at,
				activity: slotActivity(slot)
			});
		}
	}
	return shots.sort((a, b) => b.at.getTime() - a.at.getTime()).slice(0, max);
}

/** An app or address as `timesheet/statistics/activities` returns it. */
export interface DeskActivityInput {
	title?: string | null;
	duration?: number | string | null;
	durationPercentage?: number | string | null;
	sessions?: number | string | null;
}

export interface DeskApp {
	title: string;
	/** Minutes. */
	minutes: number;
	percent: number;
	sessions: number;
	/** An address (a URL), not an application. */
	url: boolean;
}

/** The team's apps and addresses (the API sums the top five), the longest first. */
export function deskApps(activities: readonly DeskActivityInput[] | null | undefined): DeskApp[] {
	return (activities ?? [])
		.filter((activity) => !!activity?.title)
		.map((activity) => {
			const title = String(activity.title).trim();
			const percent = Number(activity.durationPercentage) || 0;
			return {
				title,
				minutes: Math.round((Number(activity.duration) || 0) / 60),
				percent: Math.max(0, Math.min(100, Math.round(percent))),
				sessions: Number(activity.sessions) || 0,
				url: /^(https?:\/\/|www\.)|\.[a-z]{2,}(\/|$)/i.test(title)
			};
		})
		.sort((a, b) => b.minutes - a.minutes);
}
