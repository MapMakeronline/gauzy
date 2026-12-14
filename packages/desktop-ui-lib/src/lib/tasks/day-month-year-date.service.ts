import { Inject, Injectable, LOCALE_ID } from '@angular/core';
import { NbNativeDateService } from '@nebular/theme';

/** How the timer writes a date in a date field: 15.12.2026. */
export const DAY_MONTH_YEAR = 'dd.MM.yyyy';

/**
 * Reads a date written day first: 15.12.2026 (also with "-" or "/", and a day or month of one digit).
 * `null` for anything else, and for a day the month does not have (31.02.2026).
 */
export function parseDayMonthYear(text: string | null | undefined): Date | null {
	const match = /^\s*(\d{1,2})[.\-/](\d{1,2})[.\-/](\d{4})\s*$/.exec(text ?? '');
	if (!match) {
		return null;
	}
	const [day, month, year] = match.slice(1).map(Number);
	const date = new Date(year, month - 1, day);
	return date.getFullYear() === year && date.getMonth() === month - 1 && date.getDate() === day ? date : null;
}

/**
 * GARD: the date fields of the timer ("Add task": due date) write a date as in Poland, 15.12.2026, where the
 * date service of Nebular wrote "Dec 15, 2026" whatever the language.
 *
 * A date picker cannot simply be given a format: with this (native) date service Nebular refuses one ("Can't
 * format native date"), and the field stays empty. So the service itself writes the date that way when no format
 * is asked for, and reads it back (a typed date is checked by reading it).
 */
@Injectable()
export class DayMonthYearDateService extends NbNativeDateService {
	constructor(@Inject(LOCALE_ID) locale: string) {
		super(locale);
	}

	public override format(date: Date, format: string): string {
		return super.format(date, format || DAY_MONTH_YEAR);
	}

	public override parse(date: string, format: string): Date {
		return parseDayMonthYear(date) ?? super.parse(date, format);
	}
}
