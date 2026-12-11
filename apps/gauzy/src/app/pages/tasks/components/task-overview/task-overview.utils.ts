import { ID, ITaskOverviewPerson, ITaskOverviewRow, ITaskOverviewSprint } from '@gauzy/contracts';

/** The bars of the time column share one scale, at least this many hours wide. */
export const MIN_SCALE_HOURS = 8;
/** On a bar shorter than this share of its scale the hours sit after the bar, not on it. */
export const LABEL_INSIDE_SHARE = 0.28;

export type OverviewGroupBy = 'none' | 'person' | 'project' | 'manager' | 'sprint';

export interface IOverviewFilters {
	search: string;
	personId: ID | '';
	projectId: ID | '';
	managerId: ID | '';
	sprintId: ID | '';
	overdueOnly: boolean;
}

export const EMPTY_FILTERS: IOverviewFilters = {
	search: '',
	personId: '',
	projectId: '',
	managerId: '',
	sprintId: '',
	overdueOnly: false
};

const time = (value?: Date | string | null) => (value ? new Date(value).getTime() : NaN);

/** A sprint as the lists name it: `Sprint 50 · Strona www · 07.12–20.12`. */
export function sprintLabel(sprint: ITaskOverviewSprint): string {
	const day = (value?: Date | string | null) => {
		const d = new Date(value as string);
		return `${String(d.getDate()).padStart(2, '0')}.${String(d.getMonth() + 1).padStart(2, '0')}`;
	};
	const dates = sprint.startDate && sprint.endDate ? `${day(sprint.startDate)}–${day(sprint.endDate)}` : '';
	return [sprint.name, sprint.projectName, dates].filter(Boolean).join(' · ');
}

/**
 * Sprints in the order a reader wants them: the ones running now first, then the coming ones (soonest first), then
 * the past ones (latest first), then those without dates.
 */
export function compareSprints(a: ITaskOverviewSprint, b: ITaskOverviewSprint, now: Date = new Date()): number {
	const t = now.getTime();
	const rank = (s: ITaskOverviewSprint) => {
		const start = time(s.startDate);
		const end = time(s.endDate);
		if (Number.isNaN(start)) return 3;
		if (start <= t && (Number.isNaN(end) || t <= end)) return 0;
		return start > t ? 1 : 2;
	};
	const ra = rank(a);
	const rb = rank(b);
	if (ra !== rb) return ra - rb;
	if (ra === 1) return time(a.startDate) - time(b.startDate);
	if (ra === 0 || ra === 2) return time(b.startDate) - time(a.startDate) || a.name.localeCompare(b.name, 'pl');
	return a.name.localeCompare(b.name, 'pl');
}

/** Seconds as the page writes hours: `7,5 h`, `0 h`. */
export function hoursLabel(seconds: number): string {
	const hours = Math.round(((seconds || 0) / 3600) * 10) / 10;
	return `${String(hours).replace('.', ',')} h`;
}

/** Whether a row passes the filters. */
export function matchesFilters(row: ITaskOverviewRow, filters: IOverviewFilters): boolean {
	if (filters.overdueOnly && !row.isOverdue) return false;
	if (filters.personId && !row.assignees.some((p) => p.id === filters.personId)) return false;
	if (filters.projectId && row.project?.id !== filters.projectId) return false;
	if (filters.managerId && !row.managers.some((p) => p.id === filters.managerId)) return false;
	if (filters.sprintId && row.sprint?.id !== filters.sprintId) return false;
	const words = filters.search.trim().toLowerCase();
	if (words) {
		const text = `${row.key} ${row.title} ${row.project?.name || ''} ${row.assignees.map((p) => p.name).join(' ')}`.toLowerCase();
		if (!words.split(/\s+/).every((word) => text.includes(word))) return false;
	}
	return true;
}

/** The people, projects and managers the filter lists offer, from the rows. */
export function filterOptions(rows: ITaskOverviewRow[]): {
	people: ITaskOverviewPerson[];
	projects: ITaskOverviewPerson[];
	managers: ITaskOverviewPerson[];
	sprints: { id: ID; name: string }[];
} {
	const collect = (pick: (row: ITaskOverviewRow) => ITaskOverviewPerson[]) => {
		const byId = new Map<ID, ITaskOverviewPerson>();
		for (const row of rows) for (const p of pick(row)) if (p?.id && p.name) byId.set(p.id, p);
		return [...byId.values()].sort((a, b) => a.name.localeCompare(b.name, 'pl'));
	};
	return {
		people: collect((row) => row.assignees),
		projects: collect((row) => (row.project ? [row.project] : [])),
		managers: collect((row) => row.managers),
		sprints: [...new Map(rows.filter((row) => row.sprint?.id).map((row) => [row.sprint.id, row.sprint])).values()]
			.sort((a, b) => compareSprints(a, b))
			.map((sprint) => ({ id: sprint.id, name: sprintLabel(sprint) }))
	};
}

/** One group of the table: its heading and rows. A row with several people is in each of their groups. */
export interface IOverviewGroup {
	key: string;
	label: string;
	rows: ITaskOverviewRow[];
}

export function groupRows(rows: ITaskOverviewRow[], by: OverviewGroupBy, noneLabel: string): IOverviewGroup[] {
	if (by === 'none') return [{ key: 'all', label: '', rows }];
	if (by === 'sprint') {
		const bySprint = new Map<string, { sprint: ITaskOverviewSprint | null; group: IOverviewGroup }>();
		for (const row of rows) {
			const key = row.sprint?.id || '';
			if (!bySprint.has(key)) {
				bySprint.set(key, { sprint: row.sprint || null, group: { key, label: row.sprint ? sprintLabel(row.sprint) : noneLabel, rows: [] } });
			}
			bySprint.get(key).group.rows.push(row);
		}
		return [...bySprint.values()]
			.sort((a, b) => (!a.sprint ? 1 : !b.sprint ? -1 : compareSprints(a.sprint, b.sprint)))
			.map((entry) => entry.group);
	}
	const groups = new Map<string, IOverviewGroup>();
	const add = (key: string, label: string, row: ITaskOverviewRow) => {
		if (!groups.has(key)) groups.set(key, { key, label, rows: [] });
		groups.get(key).rows.push(row);
	};
	for (const row of rows) {
		const people =
			by === 'person' ? row.assignees : by === 'manager' ? row.managers : row.project ? [row.project] : [];
		if (!people.length) add('', noneLabel, row);
		for (const p of people) add(p.id, p.name, row);
	}
	return [...groups.values()].sort((a, b) =>
		!a.key ? 1 : !b.key ? -1 : a.label.localeCompare(b.label, 'pl')
	);
}

/** The tiles at the top. */
export interface IOverviewSummary {
	open: number;
	projects: number;
	overdue: ITaskOverviewRow[];
	dueThisWeek: number;
	estimate: number;
	worked: number;
	workedThisWeek: number;
}

export function summarise(rows: ITaskOverviewRow[], weekStart: Date): IOverviewSummary {
	const weekEnd = weekStart.getTime() + 7 * 24 * 3600 * 1000;
	const open = rows.filter((r) => !r.isDone);
	return {
		open: open.length,
		projects: new Set(open.map((r) => r.project?.id).filter(Boolean)).size,
		overdue: open.filter((r) => r.isOverdue),
		dueThisWeek: open.filter((r) => {
			if (!r.dueDate) return false;
			const due = new Date(r.dueDate).getTime();
			return due >= weekStart.getTime() && due < weekEnd;
		}).length,
		estimate: rows.reduce((s, r) => s + r.estimate, 0),
		worked: rows.reduce((s, r) => s + r.worked, 0),
		workedThisWeek: rows.reduce((s, r) => s + r.workedThisWeek, 0)
	};
}

/**
 * One person's load this week: the open tasks assigned to them that are due this week or overdue,
 * the sum of those tasks' estimates, and how many are overdue. `share` is the sum against the busiest person's.
 */
export interface IPersonLoad {
	id: ID;
	name: string;
	initials: string;
	tasks: number;
	overdue: number;
	estimate: number;
	share: number;
}

export function workload(rows: ITaskOverviewRow[], weekStart: Date): IPersonLoad[] {
	const weekEnd = weekStart.getTime() + 7 * 24 * 3600 * 1000;
	const byId = new Map<ID, IPersonLoad>();
	for (const row of rows) {
		if (row.isDone) continue;
		const dueThisWeek = !!row.dueDate && new Date(row.dueDate).getTime() < weekEnd;
		if (!row.isOverdue && !dueThisWeek) continue;
		for (const p of row.assignees) {
			const load =
				byId.get(p.id) ??
				({
					id: p.id,
					name: p.name,
					initials: p.name.split(/\s+/).filter(Boolean).slice(0, 2).map((s) => s[0].toUpperCase()).join(''),
					tasks: 0,
					overdue: 0,
					estimate: 0,
					share: 0
				} as IPersonLoad);
			load.tasks++;
			if (row.isOverdue) load.overdue++;
			load.estimate += row.estimate;
			byId.set(p.id, load);
		}
	}
	const busiest = Math.max(0, ...[...byId.values()].map((l) => l.estimate));
	for (const load of byId.values()) load.share = busiest ? load.estimate / busiest : 0;
	return [...byId.values()].sort((a, b) => b.estimate - a.estimate || a.name.localeCompare(b.name, 'pl'));
}

/** One bar of the time column. */
export interface ITimeBar {
	kind: 'estimate' | 'worked' | 'week';
	seconds: number;
	label: string;
	/** CSS width of the fill. */
	width: string;
	inside: boolean;
	/** The worked bar past the estimate. */
	over: boolean;
	/** The estimate bar of a task without one: a guess from finished tasks like it, how many. */
	guessedFrom?: number;
}

/** The share of rows whose longest value the scale reaches; the few longer ones fill their bar. */
export const SCALE_PERCENTILE = 0.9;

/**
 * The scale the time bars share: the longest value of nine rows in ten (at least {@link MIN_SCALE_HOURS}). A few
 * tasks with hundreds of hours (imported from Hubstaff) would otherwise flatten every other bar to a sliver; theirs
 * fill the bar, and the label still tells their hours.
 */
export function timeScale(rows: ITaskOverviewRow[]): number {
	const longest = rows.map((r) => Math.max(r.estimate, r.worked, r.workedThisWeek)).sort((a, b) => a - b);
	const at = longest.length ? longest[Math.min(longest.length - 1, Math.ceil(longest.length * SCALE_PERCENTILE) - 1)] : 0;
	return Math.max(at, MIN_SCALE_HOURS * 3600);
}

export function timeBars(row: ITaskOverviewRow, scale: number): ITimeBar[] {
	const bar = (kind: ITimeBar['kind'], seconds: number, over = false, guessedFrom?: number): ITimeBar => {
		const share = scale ? Math.min(seconds, scale) / scale : 0;
		return {
			kind,
			seconds,
			// No estimate and nothing to guess it from: a dash, not a zero nobody meant.
			label: guessedFrom ? `≈ ${hoursLabel(seconds)}` : kind === 'estimate' && !seconds ? '—' : hoursLabel(seconds),
			width: seconds > 0 ? `${Math.max(Math.round(share * 100), 3)}%` : '0%',
			inside: share >= LABEL_INSIDE_SHARE,
			over,
			...(guessedFrom ? { guessedFrom } : {})
		};
	};
	return [
		bar('estimate', row.estimate, false, row.estimateGuessedFrom),
		// Past a guess is not past an estimate anyone set.
		bar('worked', row.worked, row.estimate > 0 && !row.estimateGuessedFrom && row.worked > row.estimate),
		bar('week', row.workedThisWeek)
	];
}

/** The rows as CSV (semicolons, as Polish Excel opens it), in the table's columns. */
export function toCsv(rows: ITaskOverviewRow[], dueLabel: (row: ITaskOverviewRow) => string): string {
	const cell = (value: string) => `"${String(value ?? '').replace(/"/g, '""')}"`;
	const header = ['Zadanie', 'Projekt', 'Nazwisko', 'Kierownik projektu', 'Szacowany (h)', 'Rzeczywisty (h)', 'W tym tygodniu (h)', 'Termin', 'Dokument'];
	const hours = (s: number) => String(Math.round((s / 3600) * 100) / 100).replace('.', ',');
	const lines = rows.map((r) =>
		[
			`${r.key} ${r.title}`.trim(),
			r.project?.name || '',
			r.assignees.map((p) => p.name).join(', '),
			r.managers.map((p) => p.name).join(', '),
			hours(r.estimate),
			hours(r.worked),
			hours(r.workedThisWeek),
			dueLabel(r),
			r.document?.url || ''
		]
			.map(cell)
			.join(';')
	);
	// The byte order mark makes Excel read the file as UTF-8 (Polish letters).
	return '﻿' + [header.map(cell).join(';'), ...lines].join('\r\n');
}
