/**
 * The timer never watches for inactivity (no "are you still working?" check after minutes without mouse or keyboard
 * input), whatever the organization's "track inactivity" switch says: the switch reaches a timer only through a
 * cached user lookup (up to a day late), and the check is not wanted.
 */
export const DETECT_INACTIVITY = false;

/**
 * Whether the timer watches for inactivity: never while DETECT_INACTIVITY is off, else as the organization allows.
 *
 * @param allowTrackInactivity The organization's switch, as the sign-in stored it.
 */
export function isInactivityDetected(allowTrackInactivity: boolean | null | undefined): boolean {
	return DETECT_INACTIVITY && allowTrackInactivity === true;
}

/**
 * The timer reports no keyboard, mouse or overall activity for its time slots (0 %), from its own counter or from
 * ActivityWatch: the activity level, read from mouse and keyboard input, is not measured.
 */
export const MEASURE_INPUT_ACTIVITY = false;

/** The activity a time slot reports when it is not measured (MEASURE_INPUT_ACTIVITY off). */
export const UNMEASURED_ACTIVITY = Object.freeze({ keyboard: 0, mouse: 0, system: 0 });
