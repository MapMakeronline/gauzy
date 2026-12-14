import { DETECT_INACTIVITY, isInactivityDetected, MEASURE_INPUT_ACTIVITY, UNMEASURED_ACTIVITY } from './inactivity-policy';

/** The timer never watches for inactivity, even where the organization allows it. */
describe('isInactivityDetected', () => {
	it('is switched off for this build', () => {
		expect(DETECT_INACTIVITY).toBe(false);
	});

	it.each([true, false, null, undefined])('is off when the organization says %p', (allowTrackInactivity) => {
		expect(isInactivityDetected(allowTrackInactivity)).toBe(false);
	});
});

/** The activity level (mouse and keyboard input) is not measured: every slot reports 0 %. */
describe('input activity', () => {
	it('is not measured for this build, and a slot reports none', () => {
		expect(MEASURE_INPUT_ACTIVITY).toBe(false);
		expect(UNMEASURED_ACTIVITY).toEqual({ keyboard: 0, mouse: 0, system: 0 });
	});
});
