import { ITaskRecurrenceRule, TaskRecurrenceFrequencyEnum } from '@gauzy/contracts';

const DAY_MS = 24 * 60 * 60 * 1000;

function daysInMonth(year: number, month: number): number {
	return new Date(Date.UTC(year, month + 1, 0)).getUTCDate();
}

/**
 * The due date of the next task of a rule, after `from` (the finished task's due date, or the moment it was finished
 * when it had none). The time of day of `from` is kept.
 * - daily: `interval` days on;
 * - weekly: `interval` weeks on, then moved to the rule's weekday within that week when one is set;
 * - monthly: `interval` months on, on the rule's day of the month (or `from`'s), the last day of a shorter month.
 * `null` when the next date falls after the rule's end.
 */
export function nextOccurrence(rule: ITaskRecurrenceRule, from: Date): Date | null {
	const interval = Math.max(1, Math.floor(Number(rule.interval) || 1));
	const base = new Date(from.getTime());
	let next: Date;

	switch (rule.frequency) {
		case TaskRecurrenceFrequencyEnum.DAILY:
			next = new Date(base.getTime() + interval * DAY_MS);
			break;
		case TaskRecurrenceFrequencyEnum.WEEKLY: {
			next = new Date(base.getTime() + interval * 7 * DAY_MS);
			if (rule.weekday !== null && rule.weekday !== undefined) {
				const weekday = ((Math.floor(rule.weekday) % 7) + 7) % 7;
				next = new Date(next.getTime() + (weekday - next.getUTCDay()) * DAY_MS);
				// Never on or before the finished task's own date.
				if (next.getTime() <= base.getTime()) next = new Date(next.getTime() + 7 * DAY_MS);
			}
			break;
		}
		case TaskRecurrenceFrequencyEnum.MONTHLY: {
			const totalMonths = base.getUTCMonth() + interval;
			const year = base.getUTCFullYear() + Math.floor(totalMonths / 12);
			const month = totalMonths % 12;
			const wanted = rule.monthDay ? Math.min(Math.max(1, Math.floor(rule.monthDay)), 31) : base.getUTCDate();
			const day = Math.min(wanted, daysInMonth(year, month));
			next = new Date(
				Date.UTC(year, month, day, base.getUTCHours(), base.getUTCMinutes(), base.getUTCSeconds(), base.getUTCMilliseconds())
			);
			break;
		}
		default:
			return null;
	}

	if (rule.endsOn && next.getTime() > new Date(rule.endsOn).getTime()) return null;
	return next;
}

/** Whether a rule is one the platform can follow. */
export function isValidRule(rule: Partial<ITaskRecurrenceRule>): boolean {
	if (!Object.values(TaskRecurrenceFrequencyEnum).includes(rule.frequency as TaskRecurrenceFrequencyEnum)) return false;
	if (rule.interval !== undefined && (!Number.isInteger(rule.interval) || rule.interval < 1 || rule.interval > 365))
		return false;
	if (rule.weekday !== undefined && rule.weekday !== null && (rule.weekday < 0 || rule.weekday > 6)) return false;
	if (rule.monthDay !== undefined && rule.monthDay !== null && (rule.monthDay < 1 || rule.monthDay > 31)) return false;
	return true;
}
