import { ITaskStatus, OrganizationSprintStatusEnum, TaskStatusEnum } from '@gauzy/contracts';
import { isTaskFinished, nextSprintDates, nextSprintName, pickNextSprint } from './organization-sprint-rollover.utils';

describe('sprint roll-over', () => {
	describe('isTaskFinished', () => {
		it('trusts a status record that says done', () => {
			expect(isTaskFinished({ status: 'Zrobione' as any, taskStatus: { isDone: true } as ITaskStatus })).toBe(true);
		});

		it('counts done, completed and cancelled as finished, whatever the case', () => {
			expect(isTaskFinished({ status: TaskStatusEnum.DONE })).toBe(true);
			expect(isTaskFinished({ status: 'Completed' as any })).toBe(true);
			expect(isTaskFinished({ status: TaskStatusEnum.CANCELLED })).toBe(true);
		});

		it('rolls everything else over', () => {
			expect(isTaskFinished({ status: TaskStatusEnum.OPEN })).toBe(false);
			expect(isTaskFinished({ status: TaskStatusEnum.IN_REVIEW })).toBe(false);
			expect(isTaskFinished({ status: undefined })).toBe(false);
		});
	});

	describe('nextSprintName', () => {
		it('counts on', () => {
			expect(nextSprintName('Sprint 50')).toBe('Sprint 51');
			expect(nextSprintName('S09')).toBe('S10');
			expect(nextSprintName('Sprint 099')).toBe('Sprint 100');
		});

		it('adds 2 to a name without a number', () => {
			expect(nextSprintName('Release')).toBe('Release 2');
			expect(nextSprintName('')).toBe('Sprint 2');
		});
	});

	describe('nextSprintDates', () => {
		it('starts the day after the sprint ends and lasts as long', () => {
			const dates = nextSprintDates({
				startDate: new Date('2026-12-01T00:00:00Z'),
				endDate: new Date('2026-12-14T00:00:00Z'),
				length: 14
			});

			expect(dates.startDate.toISOString()).toBe('2026-12-15T00:00:00.000Z');
			expect(dates.endDate.toISOString()).toBe('2026-12-28T00:00:00.000Z');
			expect(dates.length).toBe(14);
		});

		it('works from the start and length when there is no end', () => {
			const dates = nextSprintDates({ startDate: new Date('2026-12-01T00:00:00Z'), length: 7 });

			expect(dates.startDate.toISOString()).toBe('2026-12-08T00:00:00.000Z');
		});

		it('falls back to a week from now', () => {
			const now = new Date('2026-12-08T00:00:00Z');
			const dates = nextSprintDates({}, now);

			expect(dates.startDate).toEqual(now);
			expect(dates.length).toBe(7);
		});
	});

	describe('pickNextSprint', () => {
		const current = { id: 's50', startDate: new Date('2026-12-01') };

		it('takes the earliest later sprint that is not completed', () => {
			const next = pickNextSprint(current, [
				{ id: 's50', startDate: new Date('2026-12-01') },
				{ id: 's52', startDate: new Date('2026-12-29') },
				{ id: 's51', startDate: new Date('2026-12-15') },
				{ id: 's49', startDate: new Date('2026-11-17') }
			]);

			expect(next?.id).toBe('s51');
		});

		it('skips completed sprints, including those the old button only switched off', () => {
			const next = pickNextSprint(current, [
				{ id: 's51', startDate: new Date('2026-12-15'), status: OrganizationSprintStatusEnum.COMPLETED },
				{ id: 's52', startDate: new Date('2026-12-29'), isActive: false },
				{ id: 's53', startDate: new Date('2027-01-12') }
			]);

			expect(next?.id).toBe('s53');
		});

		it('finds none when there is no later sprint', () => {
			expect(pickNextSprint(current, [{ id: 's49', startDate: new Date('2026-11-17') }])).toBeNull();
		});
	});
});
