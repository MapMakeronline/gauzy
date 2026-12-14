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
 * GARD: the timer measures the activity level of its time slots (keyboard, mouse and overall, from its own counter
 * or from ActivityWatch), as it did up to 0.2.1. Switched off, every slot reports 0 % (UNMEASURED_ACTIVITY). The
 * automatic break does not depend on it: it reads the idle time of the system.
 */
export const MEASURE_INPUT_ACTIVITY = true;

/** The activity a time slot reports when it is not measured (MEASURE_INPUT_ACTIVITY off). */
export const UNMEASURED_ACTIVITY = Object.freeze({ keyboard: 0, mouse: 0, system: 0 });
