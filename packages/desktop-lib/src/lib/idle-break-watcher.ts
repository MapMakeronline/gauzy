import { logger } from '@gauzy/desktop-core';
import { BrowserWindow, powerMonitor } from 'electron';

/**
 * GARD (decision of the owners, 2026-12-14): after this many minutes without keyboard and mouse the running timer
 * is switched to the employee's task "Przerwa" (break). The only place the limit is set.
 */
export const IDLE_BREAK_MINUTES = 15;

/** How often the watcher looks, in milliseconds. */
const TICK_MS = 5000;
/** A pause between two looks longer than this means the computer slept (or was frozen) in between. */
const SLEEP_GAP_MS = 60 * 1000;

/**
 * GARD: watches how long the employee has been away from the keyboard and mouse while the timer of this computer
 * runs, and tells the timer window:
 *
 * - `gard_idle_break` `{ since }` once the employee has been away for `IDLE_BREAK_MINUTES`: the window switches the
 *   running timer to the task "Przerwa", counted from `since`, the last moment the employee was at the computer.
 *   A dark or locked screen is time away like any other. So is a sleep of the computer: the system's own idle
 *   time cannot be trusted across a sleep, so the watcher keeps the last moment it saw the employee itself, and
 *   the time asleep counts as time away.
 * - `gard_idle_return` `{ since }` when the employee is back at the (unlocked) computer after that: the window
 *   only says that the break is being counted. Nothing switches back by itself: the employee picks the task.
 *
 * It never stops the timer and never removes time. It replaces the inactivity window of Gauzy ("Are you still
 * working?"), which is not started any more: that one stopped the timer, and could delete time, when nobody answered.
 */
export class IdleBreakWatcher {
	private _interval: ReturnType<typeof setInterval> | null = null;
	private _lastTickAt = 0;
	/** The last moment the employee was known to be at the computer. */
	private _lastActiveAt = 0;
	/** The window was told about the break of the absence going on. */
	private _told = false;
	private readonly _onResume = () => this.tick();

	constructor(
		private readonly _window: BrowserWindow,
		private readonly _limitMs = IDLE_BREAK_MINUTES * 60 * 1000,
		private readonly _now: () => number = () => Date.now()
	) {}

	public start(): void {
		this.stop();
		const now = this._now();
		this._lastTickAt = now;
		this._lastActiveAt = now - this.idleMs;
		this._told = false;
		this._interval = setInterval(() => this.tick(), TICK_MS);
		powerMonitor.on('resume', this._onResume);
	}

	public stop(): void {
		if (this._interval) {
			clearInterval(this._interval);
			this._interval = null;
		}
		powerMonitor.removeListener('resume', this._onResume);
	}

	/** One look at the keyboard and mouse (public for the tests). */
	public tick(): void {
		try {
			const now = this._now();
			const sinceLastTick = now - this._lastTickAt;
			this._lastTickAt = now;
			const idleMs = this.idleMs;
			const slept = sinceLastTick > SLEEP_GAP_MS;
			// Keyboard or mouse were used since the last look. Not asked right after a sleep: the wake-up itself may
			// reset the system's idle time, and the time asleep is time away.
			const used = !slept && idleMs < sinceLastTick;
			if (used) {
				this._lastActiveAt = now - idleMs;
				if (this._told && !this.isLocked) {
					this._told = false;
					this.send('gard_idle_return', {});
				}
			}
			if (!this._told && now - this._lastActiveAt >= this._limitMs) {
				this._told = true;
				logger.info(`Idle break: away since ${new Date(this._lastActiveAt).toISOString()}`);
				this.send('gard_idle_break', { since: new Date(this._lastActiveAt).toISOString() });
			}
		} catch (error) {
			logger.error('The idle break watcher failed', error);
		}
	}

	private get idleMs(): number {
		return Math.max(0, powerMonitor.getSystemIdleTime()) * 1000;
	}

	private get isLocked(): boolean {
		return powerMonitor.getSystemIdleState(1) === 'locked';
	}

	private send(channel: string, payload: Record<string, unknown>): void {
		if (this._window && !this._window.isDestroyed()) {
			this._window.webContents.send(channel, payload);
		}
	}
}
