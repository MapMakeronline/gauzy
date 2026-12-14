import { DayMonthYearDateService, parseDayMonthYear } from './day-month-year-date.service';

/** GARD: the due date of "Add task" read "Dec 15, 2026" in the Polish timer. */
describe('DayMonthYearDateService', () => {
	const service = new DayMonthYearDateService('en-US');
	const date = new Date(2026, 11, 15);

	it('writes a date as 15.12.2026 when no format is asked for (what a date field does)', () => {
		expect(service.format(date, undefined)).toBe('15.12.2026');
		expect(service.format(new Date(2026, 0, 5), undefined)).toBe('05.01.2026');
	});

	it('keeps a format that is asked for (the time fields)', () => {
		expect(service.format(date, 'yyyy-MM-dd')).toBe('2026-12-15');
	});

	it('reads back what it wrote: the field stays valid, and a typed date is taken', () => {
		expect(service.parse('15.12.2026', undefined)).toEqual(date);
		expect(service.isValidDateString('15.12.2026', undefined)).toBe(true);
		expect(service.parse('5.1.2026', undefined)).toEqual(new Date(2026, 0, 5));
	});

	it('still reads what the native service read', () => {
		expect(service.parse('Dec 15, 2026', undefined).getDate()).toBe(15);
		expect(service.isValidDateString('no date', undefined)).toBe(false);
	});

	it('is still the native service for Nebular (a date picker without a format works with it)', () => {
		expect(service.getId()).toBe('native');
	});

	it('does not take a day the month does not have, or anything else', () => {
		expect(parseDayMonthYear('31.02.2026')).toBeNull();
		expect(parseDayMonthYear('2026-12-15')).toBeNull();
		expect(parseDayMonthYear('')).toBeNull();
		expect(parseDayMonthYear(null)).toBeNull();
	});
});
