import { ITaskOverviewRow } from '@gauzy/contracts';
import {
	compareSprints,
	sprintLabel,
	EMPTY_FILTERS,
	filterOptions,
	groupRows,
	hoursLabel,
	matchesFilters,
	summarise,
	timeBars,
	timeScale,
	toCsv,
	workload
} from './task-overview.utils';

const H = 3600;
const row = (over: Partial<ITaskOverviewRow>): ITaskOverviewRow => ({
	id: 'x',
	key: 'STR-1',
	title: 'Task',
	isDone: false,
	isOverdue: false,
	dueDate: null,
	project: { id: 'p1', name: 'Strona www' },
	assignees: [{ id: 'e1', name: 'Anna Kowalska' }],
	managers: [{ id: 'm1', name: 'Marek Wójcik' }],
	estimate: 6 * H,
	worked: 7.5 * H,
	workedThisWeek: 3 * H,
	document: null,
	...over
});

describe('task overview page', () => {
	it('writes hours the Polish way', () => {
		expect(hoursLabel(7.5 * H)).toBe('7,5 h');
		expect(hoursLabel(0)).toBe('0 h');
	});

	it('filters by person, project, manager, overdue and words', () => {
		const a = row({ id: 'a', title: 'Formularz kontaktowy', isOverdue: true });
		const b = row({ id: 'b', key: 'MAP-2', title: 'Warstwa działek', project: { id: 'p2', name: 'Mapy' }, assignees: [{ id: 'e2', name: 'Tomasz Rutkowski' }], managers: [] });
		const rows = [a, b];
		const ids = (f: Partial<typeof EMPTY_FILTERS>) => rows.filter((r) => matchesFilters(r, { ...EMPTY_FILTERS, ...f })).map((r) => r.id);
		expect(ids({})).toEqual(['a', 'b']);
		expect(ids({ personId: 'e2' })).toEqual(['b']);
		expect(ids({ projectId: 'p1' })).toEqual(['a']);
		expect(ids({ managerId: 'm1' })).toEqual(['a']);
		expect(ids({ overdueOnly: true })).toEqual(['a']);
		expect(ids({ search: 'działek map' })).toEqual(['b']);
		expect(filterOptions(rows).people.map((p) => p.name)).toEqual(['Anna Kowalska', 'Tomasz Rutkowski']);
	});

	it('groups a task under each of its people, those without one last', () => {
		const groups = groupRows(
			[
				row({ id: 'a', assignees: [{ id: 'e1', name: 'Zofia' }, { id: 'e2', name: 'Anna' }] }),
				row({ id: 'b', assignees: [] })
			],
			'person',
			'—'
		);
		expect(groups.map((g) => [g.label, g.rows.map((r) => r.id)])).toEqual([
			['Anna', ['a']],
			['Zofia', ['a']],
			['—', ['b']]
		]);
	});

	it('sums the tiles and the load', () => {
		const weekStart = new Date('2026-12-07T00:00:00');
		const rows = [
			row({ id: 'a', isOverdue: true, dueDate: new Date('2026-12-05T00:00:00') }),
			row({ id: 'b', dueDate: new Date('2026-12-10T00:00:00'), estimate: 30 * H, assignees: [{ id: 'e1', name: 'Anna Kowalska' }] }),
			row({ id: 'c', isDone: true })
		];
		const summary = summarise(rows, weekStart);
		expect(summary.open).toBe(2);
		expect(summary.overdue.map((r) => r.id)).toEqual(['a']);
		expect(summary.dueThisWeek).toBe(1);

		const later = row({ id: 'd', dueDate: new Date('2026-12-20T00:00:00'), estimate: 50 * H });
		const undated = row({ id: 'e', estimate: 50 * H });
		const tomasz = row({ id: 'f', dueDate: new Date('2026-12-08T00:00:00'), estimate: 9 * H, assignees: [{ id: 'e2', name: 'Tomasz Rutkowski' }] });
		const [anna, tom] = workload([...rows, later, undated, tomasz], weekStart);
		// Only this week's and overdue tasks count: 6 h + 30 h, not the later, undated or done ones.
		expect(anna).toEqual(expect.objectContaining({ name: 'Anna Kowalska', initials: 'AK', tasks: 2, overdue: 1, estimate: 36 * H, share: 1 }));
		expect(tom).toEqual(expect.objectContaining({ tasks: 1, estimate: 9 * H, share: 0.25 }));
	});

	it('draws the three bars on one scale, the hours on a long bar and after a short one, orange past the estimate', () => {
		const r = row({ estimate: 6 * H, worked: 7.5 * H, workedThisWeek: 1 * H });
		const scale = timeScale([r]);
		expect(scale).toBe(8 * H); // at least eight hours wide
		const [estimate, worked, week] = timeBars(r, scale);
		expect(estimate).toEqual(expect.objectContaining({ width: '75%', inside: true, over: false }));
		expect(worked).toEqual(expect.objectContaining({ width: '94%', inside: true, over: true }));
		expect(week).toEqual(expect.objectContaining({ width: '13%', inside: false, label: '1 h' }));
		expect(timeBars(row({ workedThisWeek: 0 }), scale)[2].width).toBe('0%');
	});

	it('marks a guessed estimate and does not call the work past it over', () => {
		const r = row({ estimate: 4 * H, estimateGuessedFrom: 5, worked: 6 * H });
		const [estimate, worked] = timeBars(r, timeScale([r]));
		expect(estimate).toEqual(expect.objectContaining({ label: '≈ 4 h', guessedFrom: 5 }));
		expect(worked.over).toBe(false);
		expect(timeBars(row({ estimate: 0 }), 8 * H)[0].label).toBe('—');
	});

	it('groups by sprint: the running sprint first, then the coming, then the past, tasks without a sprint last', () => {
		const now = new Date('2026-12-11T12:00:00');
		const past = { id: 's1', name: 'Sprint 49', startDate: '2026-11-23', endDate: '2026-12-06' };
		const current = { id: 's2', name: 'Sprint 50', startDate: '2026-12-07', endDate: '2026-12-20', projectName: 'Strona www' };
		const next = { id: 's3', name: 'Sprint 51', startDate: '2026-12-21', endDate: '2027-01-03' };
		expect([past, next, current].sort((a, b) => compareSprints(a, b, now)).map((s) => s.id)).toEqual(['s2', 's3', 's1']);
		expect(sprintLabel(current)).toBe('Sprint 50 · Strona www · 07.12–20.12');

		// The grouping orders by today: a sprint far ahead is still coming.
		const later = { id: 's3', name: 'Sprint 99', startDate: '2099-01-05', endDate: '2099-01-18' };
		const rows = [row({ id: 'a', sprint: past }), row({ id: 'b' }), row({ id: 'c', sprint: later }), row({ id: 'd', sprint: past })];
		const groups = groupRows(rows, 'sprint', '—');
		expect(groups.map((g) => [g.key, g.rows.map((r) => r.id)])).toEqual([
			['s3', ['c']],
			['s1', ['a', 'd']],
			['', ['b']]
		]);
		expect(matchesFilters(rows[0], { ...EMPTY_FILTERS, sprintId: 's1' })).toBe(true);
		expect(matchesFilters(rows[1], { ...EMPTY_FILTERS, sprintId: 's1' })).toBe(false);
	});

	it('exports CSV for Polish Excel', () => {
		const csv = toCsv([row({ title: 'Raport "Q4"', document: { name: 'x', url: 'https://d/x' } })], () => '05.12.2026');
		expect(csv.startsWith('﻿"Zadanie";')).toBe(true);
		expect(csv).toContain('"STR-1 Raport ""Q4""";"Strona www";"Anna Kowalska";"Marek Wójcik";"6";"7,5";"3";"05.12.2026";"https://d/x"');
	});

	it('keeps the bars readable next to a few tasks with hundreds of hours', () => {
		const H = 3600;
		const rows = Array.from({ length: 20 }, (_, i) => ({ estimate: 0, worked: (i + 1) * H, workedThisWeek: H }) as any);
		rows.push({ estimate: 0, worked: 600 * H, workedThisWeek: 0 } as any);

		// Nine rows in ten reach 19 h: the 600 h task fills its bar instead of flattening the others.
		expect(timeScale(rows)).toBe(19 * H);
		const [, worked, week] = timeBars(rows[0], timeScale(rows));
		expect(parseFloat(worked.width)).toBeGreaterThan(3);
		expect(week.seconds).toBe(H);
		expect(timeBars(rows[20], timeScale(rows))[1].width).toBe('100%');
	});
});
