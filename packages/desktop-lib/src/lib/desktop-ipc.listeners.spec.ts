/**
 * GARD: a new profile of the timer took no screenshots ("Screen capture is not allowed"), and after a start the
 * window sometimes stayed at "00h 00m" until "Refresh" was clicked.
 *
 * Both came from the order of two things at the start of the timer app: the update check (a request to GitHub) and
 * the window reporting the server ready. The main listeners are registered after the check. When the window was
 * faster, `removeMainListener()` removed the 'update_timer_auth_config' listener that `ipcTimer` had just
 * registered (the organization's settings, screenshots among them, never reached the main process), and the
 * window's "time_tracker_ready" was sent before anything listened for it.
 *
 * The functions need a running Electron, so the checks read the sources.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const ipc = readFileSync(join(__dirname, 'desktop-ipc.ts'), 'utf8');
const app = readFileSync(join(__dirname, '../../../../apps/desktop-timer/src/index.ts'), 'utf8');

/** The channels a `remove...Listener` function removes. */
function removedBy(name: string): string[] {
	const body = new RegExp(`export function ${name}\\(\\) \\{[\\s\\S]*?\\n\\}`).exec(ipc)?.[0] ?? '';
	const list = /= \[([\s\S]*?)\];/.exec(body)?.[1] ?? '';
	return [...list.matchAll(/'([^']+)'/g)].map((match) => match[1]);
}

/** The channels a function of desktop-ipc.ts listens on with `ipcMain.on`. */
function listenedIn(name: string): string[] {
	const start = ipc.indexOf(`export function ${name}(`);
	const next = ipc.indexOf('\nexport function ', start + 1);
	return [...ipc.slice(start, next === -1 ? undefined : next).matchAll(/ipcMain\.on\('([^']+)'/g)].map((m) => m[1]);
}

describe('GARD: the listeners of the timer survive a slow update check', () => {
	it('removeMainListener() removes only listeners that ipcMainHandler() registers again', () => {
		const main = listenedIn('ipcMainHandler');
		expect(removedBy('removeMainListener').length).toBeGreaterThan(5);
		expect(removedBy('removeMainListener').filter((channel) => !main.includes(channel))).toEqual([]);
	});

	it("'update_timer_auth_config' is a listener of ipcTimer(), removed with the timer listeners", () => {
		expect(listenedIn('ipcTimer')).toContain('update_timer_auth_config');
		expect(removedBy('removeTimerListener')).toContain('update_timer_auth_config');
		expect(removedBy('removeMainListener')).not.toContain('update_timer_auth_config');
	});

	it('a window that reported the server ready before the main listeners existed is asked for "ready" again', () => {
		const registered = app.indexOf('ipcMainHandler(store, startServer, knex');
		const asked = app.indexOf("timeTrackerWindow.webContents.send('ready_to_show_renderer')", registered);
		expect(registered).toBeGreaterThan(-1);
		expect(app.slice(registered, asked)).toMatch(/if \(isAlreadyRun && timeTrackerWindow/);
		expect(asked - registered).toBeLessThan(900);
	});
});
