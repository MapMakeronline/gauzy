import { OrganizationSprintStatusEnum } from '@gauzy/contracts';
import { currentSprint, isSprintOver } from './current-sprint';

const sprint = (id: string, status: OrganizationSprintStatusEnum, startDate: string, endDate: string) =>
	({ id, status, startDate: new Date(startDate), endDate: new Date(endDate) }) as any;

/** GARD: which sprint "Add task" proposes. */
describe('currentSprint', () => {
	const UPCOMING = OrganizationSprintStatusEnum.UPCOMING;
	const ACTIVE = OrganizationSprintStatusEnum.ACTIVE;
	const COMPLETED = OrganizationSprintStatusEnum.COMPLETED;
	// as on the GARD server on 14.12.2026: both planned sprints are "upcoming"
	const s50 = sprint('s50', UPCOMING, '2026-12-06T23:00:00Z', '2026-12-11T00:00:00Z');
	const s51 = sprint('s51', UPCOMING, '2026-12-13T23:00:00Z', '2026-12-18T00:00:00Z');
	const monday = new Date('2026-12-14T11:00:00Z');

	it('is the one active sprint', () => {
		const active = sprint('a', ACTIVE, '2026-11-01T00:00:00Z', '2026-11-05T00:00:00Z');
		expect(currentSprint([s50, s51, active], monday)).toBe(active);
	});

	it('without an active one, is the sprint whose days hold today', () => {
		expect(currentSprint([s50, s51], monday)).toBe(s51);
	});

	it('holds the whole last day of the sprint', () => {
		expect(currentSprint([s50, s51], new Date('2026-12-18T15:00:00Z'))).toBe(s51);
		expect(currentSprint([s50, s51], new Date('2026-12-19T10:00:00Z'))).toBeNull();
	});

	it('is never a completed sprint', () => {
		expect(currentSprint([{ ...s51, status: COMPLETED }], monday)).toBeNull();
	});

	it('of two active sprints, is the one of today', () => {
		const a50 = { ...s50, status: ACTIVE };
		const a51 = { ...s51, status: ACTIVE };
		expect(currentSprint([a50, a51], monday)).toBe(a51);
	});

	it('is none without sprints', () => {
		expect(currentSprint([], monday)).toBeNull();
		expect(currentSprint(null, monday)).toBeNull();
	});
});

/** GARD: which sprints "Add task" leaves out. */
describe('isSprintOver', () => {
	const UPCOMING = OrganizationSprintStatusEnum.UPCOMING;
	const monday = new Date('2026-12-14T11:00:00Z');
	const s50 = sprint('s50', UPCOMING, '2026-12-06T23:00:00Z', '2026-12-11T00:00:00Z');
	const s51 = sprint('s51', UPCOMING, '2026-12-13T23:00:00Z', '2026-12-18T00:00:00Z');
	const s52 = sprint('s52', UPCOMING, '2026-12-20T23:00:00Z', '2026-12-25T00:00:00Z');

	it('last week\'s sprint is over although the server still calls it "upcoming"', () => {
		expect(isSprintOver(s50, monday)).toBe(true);
	});

	it('the current sprint and the ones to come are not', () => {
		expect([s51, s52].map((s) => isSprintOver(s, monday))).toEqual([false, false]);
	});

	it('a sprint is not over on its last day, and is the day after', () => {
		expect(isSprintOver(s51, new Date('2026-12-18T15:00:00Z'))).toBe(false);
		expect(isSprintOver(s51, new Date('2026-12-19T10:00:00Z'))).toBe(true);
	});

	it('a completed sprint is over whatever its dates; one without an end date only when completed', () => {
		expect(isSprintOver({ ...s52, status: OrganizationSprintStatusEnum.COMPLETED }, monday)).toBe(true);
		expect(isSprintOver({ status: UPCOMING, endDate: null } as any, monday)).toBe(false);
	});
});
