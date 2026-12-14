import { __stores__ } from '@datorama/akita';
import { IUser } from '@gauzy/contracts';
import { AbstractCacheService } from '../../services/abstract-cache.service';

/**
 * GARD: what belongs to the account signed in and must not reach the next one.
 *
 * Timer GARD 0.2.2 on a shared computer: an employee signs out, the office account signs in, and the timer goes on
 * asking the server with that employee's id and the office's token. `/user/me` was cached in memory under the key "me" for
 * five minutes; the sign-out emptied the store and localStorage but not that copy, and the time tracker wrote the
 * cached user back into the store, which is kept on disk (`window-state.json`), so it survived a restart too.
 */

/** Akita stores that hold the choices and lists of the account signed in. `app` and `persist` are reset by `Store.clear()`. */
export const USER_SCOPED_STORES: readonly string[] = [
	'_timeTracker',
	'_projectSelector',
	'_taskSelector',
	'_teamSelector',
	'_clientSelector',
	'_note',
	'_taskTable',
	'_actionButton',
	'_searchTerm',
	'_recap',
	'_weeklyRecap',
	'_monthlyRecap',
	'_request',
	'timesheet-filter'
];

/**
 * Empty every cache and put the user's stores (timer state, selected client, project, team, task and note, the lists
 * behind them, the recaps) back to their initial state. Called on sign-out and when another account signs in.
 */
export function clearUserSessionData(): void {
	AbstractCacheService.clearAll();

	for (const name of USER_SCOPED_STORES) {
		const store = __stores__[name];
		if (!store) {
			continue; // not created in this window
		}
		// A store built before `akitaConfig({ resettable: true })` has no initial state to go back to: `reset()` would
		// leave it `{}` and its selectors would read `undefined`.
		// (`_initialState` is private to Akita: there is no public way to ask.)
		if ((store as any)._initialState === undefined) {
			console.warn(`[Session] Store "${name}" cannot be reset`);
			continue;
		}
		try {
			store.reset();
		} catch (error) {
			console.error(`[Session] Could not reset the store "${name}":`, error);
		}
	}
}

/** Who a token was issued to: the `id` and `employeeId` claims of the JWT. `null` when it cannot be read. */
export function tokenIdentity(token: string | null | undefined): { userId: string; employeeId: string | null } | null {
	try {
		const part = token?.split('.')[1];
		if (!part) {
			return null;
		}
		const base64 = part.replace(/-/g, '+').replace(/_/g, '/');
		const payload = JSON.parse(atob(base64.padEnd(base64.length + ((4 - (base64.length % 4)) % 4), '=')));
		if (!payload?.id || typeof payload.id !== 'string') {
			return null;
		}
		return { userId: payload.id, employeeId: typeof payload.employeeId === 'string' ? payload.employeeId : null };
	} catch {
		return null;
	}
}

/**
 * Does `user` belong to the account `token` was issued to?
 *
 * `true` also when the token says nothing (no token, not a JWT, no `id` claim): only a contradiction counts.
 */
export function userMatchesToken(user: IUser | null | undefined, token: string | null | undefined): boolean {
	const identity = tokenIdentity(token);
	if (!identity) {
		return true;
	}
	if (!user || user.id !== identity.userId) {
		return false;
	}
	return !identity.employeeId || user.employee?.id === identity.employeeId;
}
