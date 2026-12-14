import { BrowserWindow } from 'electron';
import { LocalStore } from '../desktop-store';

/**
 * GARD: Windows is shutting down, restarting or the user is logging off while the timer counts.
 *
 * Quitting the app normally asks "stop the timer and quit?" first (`before-quit`); at a shutdown nobody answers
 * and Windows ends the process, so the time log stayed running on the server. Here the window is asked to stop
 * the timer at once, without a question. It is a best effort (Windows gives a few seconds): a stop that does not
 * make it is handled at the next start of the timer, which closes its own abandoned time log at the moment the
 * timer was last counting (see `takeOverOwnRun` in the time tracker).
 *
 * `session-end` exists on Windows only; elsewhere this does nothing.
 *
 * @param window The time tracker window.
 */
export function stopTimerOnSessionEnd(window: BrowserWindow | null | undefined): void {
	if (!window || process.platform !== 'win32') {
		return;
	}
	(window as any).on('session-end', () => {
		try {
			const setting = LocalStore.getStore('appSetting');
			if (setting?.timerStarted && !window.isDestroyed()) {
				window.webContents.send('emergency_stop');
			}
		} catch (error) {
			console.error('ERROR: the timer could not be stopped at the end of the session:', error);
		}
	});
}
