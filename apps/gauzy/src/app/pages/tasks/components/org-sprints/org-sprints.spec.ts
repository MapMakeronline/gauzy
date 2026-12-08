import { progressOf, sectionsOf, tasksShown } from './org-sprints.utils';

const d = (s: string) => new Date(s);

describe('organization sprints', () => {
	const today = d('2026-12-08T12:00:00Z');
	const sprints: any[] = [
		{ id: 'cur', projectId: 'p1', startDate: d('2026-12-01'), endDate: d('2026-12-14'), isActive: true },
		{ id: 'next', projectId: 'p1', startDate: d('2026-12-15'), endDate: d('2026-12-28'), isActive: true },
		{ id: 'old', projectId: 'p1', startDate: d('2026-11-01'), endDate: d('2026-11-14'), status: 'completed' },
		{ id: 'hidden', projectId: 'p9', startDate: d('2026-12-01'), endDate: d('2026-12-14'), isActive: true }
	];

	it('splits current and next, leaving closed sprints and hidden projects out', () => {
		const { current, next } = sectionsOf(sprints, new Set(['p1']), today);
		expect(current.map((s) => s.id)).toEqual(['cur']);
		expect(next.map((s) => s.id)).toEqual(['next']);
	});

	it("shows mine or everyone's, and counts what is done", () => {
		const sprint: any = {
			tasks: [
				{ id: 'a', status: 'done', members: [{ id: 'e1' }] },
				{ id: 'b', status: 'open', members: [{ id: 'e2' }] }
			]
		};
		expect(tasksShown(sprint, true, 'e1').map((t) => t.id)).toEqual(['a']);
		expect(progressOf(tasksShown(sprint, false))).toEqual({ done: 1, total: 2, percent: 50 });
	});
});
