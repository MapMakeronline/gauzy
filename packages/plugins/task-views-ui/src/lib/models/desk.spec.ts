import {
	deskAlerts,
	deskCost,
	deskKpis,
	deskApps,
	deskRole,
	deskShots,
	shotPeople,
	expectedMinutes,
	parseRate,
	previousWorkday,
	riskProjects,
	sprintBreakdown,
	sprintProgress,
	untaskedPrevious,
	upcomingDeadlines,
	weekHours,
	workdaysOfWeek
} from './desk';
import { GARD_DESK_EXTRA_MANAGER_EMAILS, GARD_DESK_MANAGER_ROLES } from '../gard-desk-managers';
import { LedgerEntry } from './time-ledger';

// Thursday 17.12.2026, 10:40 (local).
const NOW = new Date(2026, 11, 17, 10, 40);

let seq = 0;
function entry(employeeId: string, day: string, minutes: number, extra: Partial<LedgerEntry> = {}): LedgerEntry {
	const [y, m, d] = day.split('-').map(Number);
	const start = new Date(y, m - 1, d, 8, 0);
	return {
		id: `e${++seq}`,
		employeeId,
		projectId: 'p1',
		projectName: 'Pilchowice',
		projectColor: null,
		taskId: 't1',
		taskTitle: 'Rysunek',
		start,
		end: new Date(start.getTime() + minutes * 60_000),
		day,
		minutes,
		manual: false,
		running: false,
		billable: false,
		source: 'DESKTOP',
		activity: 60,
		rate: null,
		currency: null,
		description: null,
		...extra
	};
}

describe('[GARD] desk: who sees which view', () => {
	it('gives the manager view by the Gauzy role (owner, managers), the employee view to the rest', () => {
		expect(GARD_DESK_MANAGER_ROLES).toEqual(['SUPER_ADMIN', 'ADMIN', 'MANAGER']);
		expect(deskRole({ role: 'SUPER_ADMIN', email: 'biuro@biurogard.com' })).toBe('manager');
		expect(deskRole({ role: 'ADMIN' })).toBe('manager');
		expect(deskRole({ role: ' manager ' })).toBe('manager');
		expect(deskRole({ role: 'EMPLOYEE', email: 'd.karwat@biurogard.com' })).toBe('employee');
		expect(deskRole({ role: 'VIEWER' })).toBe('employee');
		expect(deskRole(null)).toBe('employee');
		expect(deskRole({ role: 'EMPLOYEE', email: 'biuro@biurogard.com' })).toBe('employee');
	});

	it('keeps an extra e-mail list as an exception (empty by default)', () => {
		expect(GARD_DESK_EXTRA_MANAGER_EMAILS).toEqual([]);
		expect(deskRole({ role: 'EMPLOYEE', email: ' A@B.pl ' }, { emails: ['a@b.pl'] })).toBe('manager');
		expect(deskRole({ role: 'MANAGER' }, { roles: ['SUPER_ADMIN'] })).toBe('employee');
	});

	it('lets only a reader with the team right preview the other view', () => {
		expect(deskRole({ role: 'EMPLOYEE' }, { override: 'kierownik', team: false })).toBe('employee');
		expect(deskRole({ role: 'EMPLOYEE' }, { override: 'kierownik', team: true })).toBe('manager');
		expect(deskRole({ role: 'SUPER_ADMIN' }, { override: 'pracownik', team: true })).toBe('employee');
		expect(deskRole({ role: 'SUPER_ADMIN' }, { override: 'cokolwiek', team: true })).toBe('manager');
	});
});

describe('[GARD] desk: days and expectations', () => {
	it('knows the week, the previous working day and what is expected by now', () => {
		expect(workdaysOfWeek(NOW)).toEqual(['2026-12-14', '2026-12-15', '2026-12-16', '2026-12-17', '2026-12-18']);
		expect(previousWorkday(NOW)).toBe('2026-12-16');
		expect(previousWorkday(new Date(2026, 11, 14, 9))).toBe('2026-12-11');
		// Three full days and 2:40 of today.
		expect(expectedMinutes(NOW)).toEqual({ today: 160, week: 3 * 480 + 160 });
		expect(expectedMinutes(new Date(2026, 11, 19, 12)).today).toBe(0);
	});

	it("counts a sprint's working days left and how much of it has gone", () => {
		const progress = sprintProgress(
			{ startDate: new Date(2026, 11, 14), endDate: new Date(2026, 11, 18, 23) },
			NOW
		)!;
		expect(progress.total).toBe(5);
		expect(progress.left).toBe(2);
		expect(progress.elapsed).toBeCloseTo((3 + 160 / 480) / 5, 5);
		expect(sprintProgress(null, NOW)).toBeNull();
	});
});

describe('[GARD] desk: hours', () => {
	const entries = [
		entry('a', '2026-12-15', 13 * 60),
		entry('a', '2026-12-16', 8 * 60),
		entry('a', '2026-12-17', 120, { activity: 10, running: true }),
		entry('b', '2026-12-15', 6 * 60, { projectId: 'p2', projectName: 'Szczytna' }),
		entry('b', '2026-12-17', 60, { activity: 80 }),
		entry('c', '2026-12-10', 7 * 60)
	];
	const people = [
		{ id: 'a', name: 'Marta Stach' },
		{ id: 'b', name: 'Ewa Nowicka' },
		{ id: 'c', name: 'Jan Rutkowski' }
	];

	it('sums the team today and this week', () => {
		const kpis = deskKpis(entries, NOW);
		expect(kpis.todayMinutes).toBe(180);
		expect(kpis.weekMinutes).toBe(13 * 60 + 8 * 60 + 120 + 6 * 60 + 60);
		expect(kpis.people).toBe(2);
		expect(kpis.todayExpected).toBe(2 * 160);
		expect(kpis.activity).toBe(Math.round((10 * 120 + 80 * 60) / 180));
		expect(kpis.projectsToday).toBe(1);
	});

	it("lists each person's week with a long day and a missed previous day", () => {
		const rows = weekHours(entries, people, NOW);
		expect(rows.map((row) => row.name)).toEqual(['Marta Stach', 'Ewa Nowicka', 'Jan Rutkowski']);
		expect(rows[0].longDay).toEqual({ day: '2026-12-15', minutes: 13 * 60 });
		expect(rows[1].missedPrevious).toBe(true);
		expect(rows[0].missedPrevious).toBe(false);
		expect(rows[2].minutes).toBe(0);
	});

	it("raises the prototype's alerts", () => {
		const breakdown = sprintBreakdown(
			[
				{ id: '1', members: [], dueDate: new Date(2026, 11, 10) },
				{ id: '2', members: [{ id: 'a' }], estimate: 3600 },
				{ id: '3', members: [], dueDate: new Date(2026, 11, 1) }
			],
			(task) => (task.id === '3' ? 'completed' : task.members?.length ? 'assigned' : 'unassigned'),
			NOW
		);
		expect(breakdown).toMatchObject({ total: 3, done: 1, open: 2, noOwner: 1, noEstimate: 1, overdue: 1 });
		const alerts = deskAlerts({ entries, people, sprint: breakdown, now: NOW });
		const kinds = alerts.map((alert) => alert.kind);
		expect(kinds).toEqual(['missing', 'long', 'low-activity', 'overdue', 'no-owner', 'old-timer']);
		expect(alerts[0]).toMatchObject({ count: 2, names: ['Ewa Nowicka', 'Jan Rutkowski'], day: '2026-12-16' });
		expect(alerts[1]).toMatchObject({ count: 1, names: ['Marta Stach'], minutes: 13 * 60 });
		expect(alerts[2].names).toEqual(['Marta Stach 10%']);
		expect(alerts[5].example).toBe(true);
	});
});

describe("[GARD] desk: projects, cost and the employee's day", () => {
	it('lists open projects ending within four weeks or late, the nearest first', () => {
		const risks = riskProjects(
			[
				{ id: '1', name: 'Świeradów', endDate: new Date(2026, 11, 22) },
				{ id: '2', name: 'Lubawka', endDate: new Date(2026, 11, 10) },
				{ id: '3', name: 'Daleko', endDate: new Date(2027, 5, 1) },
				{ id: '4', name: 'Zamknięty', endDate: new Date(2026, 11, 20), status: 'completed' },
				{ id: '5', name: 'Bez daty' },
				{
					id: '6',
					name: 'Szczytna',
					endDate: new Date(2027, 0, 5),
					organizationContact: { name: 'Gmina Szczytna' }
				}
			],
			NOW
		);
		expect(risks.map((risk) => risk.name)).toEqual(['Lubawka', 'Świeradów', 'Szczytna']);
		expect(risks[0]).toMatchObject({ daysLeft: -7, overdue: true, level: 'bad' });
		expect(risks[1]).toMatchObject({ daysLeft: 5, level: 'bad' });
		expect(risks[2]).toMatchObject({ daysLeft: 19, level: 'warn', client: 'Gmina Szczytna' });
	});

	it('prices the hours at the rates and names who has none', () => {
		const entries = [
			entry('a', '2026-12-15', 120),
			entry('a', '2026-12-02', 60),
			entry('b', '2026-12-16', 60, { projectId: 'p2', projectName: 'Szczytna' }),
			entry('c', '2026-11-30', 600)
		];
		const cost = deskCost(
			entries,
			[
				{ id: 'a', name: 'Anna', rate: 90 },
				{ id: 'b', name: 'Bartek' }
			],
			NOW
		);
		expect(cost.week).toBe(180);
		expect(cost.month).toBe(270);
		expect(cost.byProject).toEqual([{ id: 'p1', name: 'Pilchowice', cost: 270 }]);
		expect(cost.missingRates).toEqual([{ id: 'b', name: 'Bartek', minutes: 60 }]);
		expect(cost.people).toBe(2);
	});

	it('reads a typed rate', () => {
		expect(parseRate('86')).toBe(86);
		expect(parseRate(' 86,50 ')).toBe(86.5);
		expect(parseRate('0')).toBeNull();
		expect(parseRate('abc')).toBeNull();
		expect(parseRate('')).toBeNull();
	});

	it("finds the reader's untasked entries and deadlines", () => {
		const mine = [
			entry('me', '2026-12-16', 50, { taskId: null }),
			entry('me', '2026-12-16', 30, { taskId: null }),
			entry('me', '2026-12-16', 30)
		];
		expect(untaskedPrevious(mine, NOW)).toEqual({ count: 2, minutes: 80 });
		const tasks = [
			{ id: '1', dueDate: new Date(2026, 11, 18) },
			{ id: '2', dueDate: new Date(2026, 11, 8) },
			{ id: '3' },
			{ id: '4', dueDate: new Date(2026, 11, 17), done: true }
		];
		const list = upcomingDeadlines(tasks, (task) => !!(task as { done?: boolean }).done, NOW);
		expect(list.map((row) => [row.task.id, row.daysLeft])).toEqual([
			['2', -9],
			['1', 1]
		]);
	});
});

describe('[GARD] desk: the Timer\'s screenshots and apps', () => {
	it('picks who tracked time since the week began, the latest first', () => {
		const list = [
			entry('a', '2026-12-14', 60),
			entry('b', '2026-12-16', 60),
			entry('c', '2026-12-10', 60),
			entry('a', '2026-12-17', 30)
		];
		expect(shotPeople(list, '2026-12-14')).toEqual(['a', 'b']);
		expect(shotPeople(list, '2026-12-14', 1)).toEqual(['a']);
	});

	it('gives a person\'s newest screenshots, once each, with the slot\'s activity', () => {
		const shots = deskShots(
			[
				{
					startedAt: '2026-12-17T08:00:00Z',
					overall: 250,
					duration: 600,
					screenshots: [{ id: 's1', thumbUrl: 't1', fullUrl: 'f1', recordedAt: '2026-12-17T08:03:00Z' }]
				},
				{
					startedAt: '2026-12-17T08:10:00Z',
					overall: null,
					screenshots: [
						{ id: 's2', fullUrl: 'f2' },
						{ id: 's1', thumbUrl: 't1', fullUrl: 'f1' },
						{ id: 's3' }
					]
				}
			],
			4
		);
		expect(shots.map((shot) => shot.id)).toEqual(['s2', 's1']);
		expect(shots[0]).toMatchObject({ thumb: 'f2', full: 'f2', activity: null });
		expect(shots[1]).toMatchObject({ thumb: 't1', full: 'f1', activity: 42 });
		expect(deskShots([{ overall: 3594, screenshots: [{ id: 'x', thumbUrl: 't' }] }])[0].activity).toBe(100);
		expect(deskShots([{ percentage: 7.4, overall: 3594, screenshots: [{ id: 'y', thumbUrl: 't' }] }])[0].activity).toBe(7);
		expect(deskShots(null)).toEqual([]);
	});

	it('lists the apps and addresses, the longest first, and tells an address from an app', () => {
		const apps = deskApps([
			{ title: 'chrome', duration: '600', durationPercentage: '20', sessions: '3' },
			{ title: 'geoportal.gov.pl', duration: 1800, durationPercentage: 60.4, sessions: 2 },
			{ title: '', duration: 100 }
		]);
		expect(apps).toEqual([
			{ title: 'geoportal.gov.pl', minutes: 30, percent: 60, sessions: 2, url: true },
			{ title: 'chrome', minutes: 10, percent: 20, sessions: 3, url: false }
		]);
		expect(deskApps(undefined)).toEqual([]);
	});
});
