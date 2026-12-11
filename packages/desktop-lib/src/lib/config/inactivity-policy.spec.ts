import { DETECT_INACTIVITY, isInactivityDetected } from './inactivity-policy';

/** The timer never watches for inactivity, even where the organization allows it. */
describe('isInactivityDetected', () => {
	it('is switched off for this build', () => {
		expect(DETECT_INACTIVITY).toBe(false);
	});

	it.each([true, false, null, undefined])('is off when the organization says %p', (allowTrackInactivity) => {
		expect(isInactivityDetected(allowTrackInactivity)).toBe(false);
	});
});
