import * as moment from 'moment';

/**
 * GARD: the big counter of the timer window shows the time of the task that runs now, and starts again at
 * 00:00:00 when the running timer is changed to another task (the change dialog, the task table, the break).
 * The time of the whole day stays under it ("Today"). Display only: the session of the main process goes on
 * counting its seconds as before, and those seconds still feed the totals of the day and the week.
 */

/**
 * The seconds of the session at which the task that runs now started.
 *
 * @param sessionStart The moment the session counts from (what the main process is given with `update_session`).
 * @param taskStart When the time log of the task that runs now started.
 */
export function taskClockOffset(sessionStart: moment.MomentInput, taskStart: moment.MomentInput): number {
	const session = moment(sessionStart);
	const task = moment(taskStart);
	if (!sessionStart || !taskStart || !session.isValid() || !task.isValid()) {
		return 0;
	}
	return Math.max(0, Math.round(task.diff(session, 'seconds', true)));
}

/**
 * What the counter shows: the seconds of the task that runs now.
 *
 * @param second The seconds of the session (`timer_push`).
 * @param offset The seconds of the session at which the task started (`taskClockOffset`).
 */
export function taskClockSeconds(second: number, offset: number): number {
	return Math.max(0, (Number(second) || 0) - (Number(offset) || 0));
}
