import { TaskRecurrenceFrequencyEnum, TaskStatusEnum } from '@gauzy/contracts';
import { isValidRule, nextOccurrence } from './task-recurrence.utils';
import { changedStatus } from './task-recurrence.listener';
import { isRecurringTaskFinished, nextTaskInput } from './task-recurrence.service';

const at = (iso: string) => new Date(iso);

describe('recurring tasks: next dates', () => {
	it('daily: interval days on, same time', () => {
		const next = nextOccurrence({ frequency: TaskRecurrenceFrequencyEnum.DAILY, interval: 2 }, at('2026-12-08T09:00:00Z'));
		expect(next?.toISOString()).toBe('2026-12-10T09:00:00.000Z');
	});

	it('weekly: a week on, or on the rule weekday of that week', () => {
		// 2026-12-08 is a Tuesday.
		const plain = nextOccurrence({ frequency: TaskRecurrenceFrequencyEnum.WEEKLY, interval: 1 }, at('2026-12-08T09:00:00Z'));
		expect(plain?.toISOString()).toBe('2026-12-15T09:00:00.000Z');

		const monday = nextOccurrence(
			{ frequency: TaskRecurrenceFrequencyEnum.WEEKLY, interval: 1, weekday: 1 },
			at('2026-12-08T09:00:00Z')
		);
		expect(monday?.toISOString()).toBe('2026-12-14T09:00:00.000Z');
		expect(monday?.getUTCDay()).toBe(1);
	});

	it('weekly: never on or before the finished task', () => {
		// From a Monday, every week on Monday: the next Monday, not the same day.
		const next = nextOccurrence(
			{ frequency: TaskRecurrenceFrequencyEnum.WEEKLY, interval: 1, weekday: 1 },
			at('2026-12-07T09:00:00Z')
		);
		expect(next?.toISOString()).toBe('2026-12-14T09:00:00.000Z');
	});

	it('monthly: on the rule day, the last day of a shorter month, across years', () => {
		const tenth = nextOccurrence(
			{ frequency: TaskRecurrenceFrequencyEnum.MONTHLY, interval: 1, monthDay: 10 },
			at('2026-12-08T09:00:00Z')
		);
		expect(tenth?.toISOString()).toBe('2027-01-10T09:00:00.000Z');

		const endOfFebruary = nextOccurrence(
			{ frequency: TaskRecurrenceFrequencyEnum.MONTHLY, interval: 1 },
			at('2027-01-31T09:00:00Z')
		);
		expect(endOfFebruary?.toISOString()).toBe('2027-02-28T09:00:00.000Z');

		const quarterly = nextOccurrence(
			{ frequency: TaskRecurrenceFrequencyEnum.MONTHLY, interval: 3 },
			at('2026-11-15T09:00:00Z')
		);
		expect(quarterly?.toISOString()).toBe('2027-02-15T09:00:00.000Z');
	});

	it('stops after the end date', () => {
		const next = nextOccurrence(
			{ frequency: TaskRecurrenceFrequencyEnum.WEEKLY, interval: 1, endsOn: at('2026-12-10T00:00:00Z') },
			at('2026-12-08T09:00:00Z')
		);
		expect(next).toBeNull();
	});

	it('checks rules', () => {
		expect(isValidRule({ frequency: TaskRecurrenceFrequencyEnum.WEEKLY, interval: 1, weekday: 3 })).toBe(true);
		expect(isValidRule({ frequency: 'yearly' as any })).toBe(false);
		expect(isValidRule({ frequency: TaskRecurrenceFrequencyEnum.WEEKLY, weekday: 7 })).toBe(false);
		expect(isValidRule({ frequency: TaskRecurrenceFrequencyEnum.MONTHLY, monthDay: 0 })).toBe(false);
		expect(isValidRule({ frequency: TaskRecurrenceFrequencyEnum.DAILY, interval: 0 })).toBe(false);
	});
});

describe('recurring tasks: the next task', () => {
	it('copies the work, opens it and moves the start with the due date', () => {
		const input = nextTaskInput(
			{
				title: 'Weekly report',
				description: '<p>Send it</p>',
				projectId: 'p1',
				priority: 'high',
				estimate: 3600,
				status: TaskStatusEnum.DONE,
				startDate: at('2026-12-07T09:00:00Z'),
				dueDate: at('2026-12-08T09:00:00Z'),
				members: [{ id: 'e1', firstName: 'x' }],
				tags: [{ id: 't1' }],
				teams: [],
				organizationId: 'o1',
				tenantId: 'te1'
			} as any,
			at('2026-12-15T09:00:00Z')
		);

		expect(input).toEqual(
			expect.objectContaining({
				title: 'Weekly report',
				projectId: 'p1',
				status: TaskStatusEnum.OPEN,
				estimate: 3600,
				members: [{ id: 'e1' }],
				tags: [{ id: 't1' }],
				organizationId: 'o1',
				tenantId: 'te1'
			})
		);
		expect((input.dueDate as Date).toISOString()).toBe('2026-12-15T09:00:00.000Z');
		expect((input.startDate as Date).toISOString()).toBe('2026-12-14T09:00:00.000Z');
		expect(input).not.toHaveProperty('id');
	});

	it('knows a finished task and a status change', () => {
		expect(isRecurringTaskFinished({ status: TaskStatusEnum.DONE })).toBe(true);
		expect(isRecurringTaskFinished({ status: TaskStatusEnum.OPEN, taskStatus: { isDone: true } as any })).toBe(true);
		expect(isRecurringTaskFinished({ status: TaskStatusEnum.IN_PROGRESS })).toBe(false);
		expect(changedStatus({ status: TaskStatusEnum.DONE } as any)).toBe(true);
		expect(changedStatus({ title: 'x' } as any)).toBe(false);
	});
});
