import { toIanaTimeZone } from './time-zone';

describe('toIanaTimeZone', () => {
	const own = Intl.DateTimeFormat().resolvedOptions().timeZone;

	it('drops the offset saved with the zone in the profile', () => {
		expect(toIanaTimeZone('Asia/Tokyo (UTC +09:00)')).toBe('Asia/Tokyo');
		expect(toIanaTimeZone('(UTC +09:00) Asia/Tokyo')).toBe('Asia/Tokyo');
	});

	it('keeps a bare IANA zone', () => {
		expect(toIanaTimeZone('America/Argentina/Buenos_Aires')).toBe('America/Argentina/Buenos_Aires');
		expect(toIanaTimeZone('UTC')).toBe('UTC');
	});

	it.each([undefined, null, '', '   ', '(UTC +01:00)', 'Not/AZone'])("gives the computer's zone for %p", (value) => {
		expect(toIanaTimeZone(value)).toBe(own);
	});
});
