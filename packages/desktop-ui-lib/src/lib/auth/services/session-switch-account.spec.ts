/**
 * GARD: one computer, two accounts (Timer GARD 0.2.2, 14.12.2026).
 *
 * An employee signs out, the office account signs in. The timer went on asking the server with the employee's id and
 * the office's token, showed the employee's name in the footer, and kept doing so after a restart: the employee's
 * user was written back into the store that is kept on disk (`window-state.json`, `_gauzyStore.app.user`). The office
 * account is an administrator, so Start could have written time to the employee.
 *
 * Cause: `/user/me` was cached in memory under the key "me" (five minutes); the sign-out emptied the store and
 * localStorage, not that copy; `setTimerDetails()` put the cached user into the store, and afterwards never replaced
 * a stored user that had an organization.
 */
import { akitaConfig, resetStores } from '@datorama/akita';
import { IAuthResponse, IUser } from '@gauzy/contracts';
import { BehaviorSubject, defer, firstValueFrom, of } from 'rxjs';
import { StorageService } from '../../services/storage.service';
import { AppQuery, AppStore, PersistQuery, PersistStore, Store } from '../../services/store.service';
import { UserOrganizationCacheService } from '../../services/user-organization-cache.service';
import { ProjectSelectorStore } from '../../shared/features/project-selector/+state/project-selector.store';
import { UserOrganizationService } from '../../time-tracker/organization-selector/user-organization.service';
import { TimeTrackerComponent } from '../../time-tracker/time-tracker.component';
import { AuthStrategy } from './auth-strategy.service';
import { tokenIdentity, userMatchesToken } from './session-data';
import { SessionIdentityService } from './session-identity.service';

akitaConfig({ resettable: true });

const ORGANIZATION = { id: 'org-gard', name: 'GARD', allowScreenshotCapture: true };

const ACCOUNTS = {
	worker: { id: 'user-worker', name: 'Pracownik Testowy', employeeId: 'employee-worker' },
	office: { id: 'user-office', name: 'Biuro GARD', employeeId: 'employee-office' }
};
type Account = keyof typeof ACCOUNTS;

/** A token as the API issues it: the user and the employee are claims of the JWT. */
const jwt = (account: Account): string =>
	[
		btoa(JSON.stringify({ alg: 'HS256', typ: 'JWT' })),
		btoa(
			JSON.stringify({
				id: ACCOUNTS[account].id,
				employeeId: ACCOUNTS[account].employeeId,
				exp: Math.floor(Date.now() / 1000) + 3600
			})
		),
		'signature'
	].join('.');

/** The sign-in answer: the employee comes without its organization. */
const loginResponse = (account: Account): IAuthResponse =>
	({
		token: jwt(account),
		refresh_token: `refresh-${account}`,
		user: {
			id: ACCOUNTS[account].id,
			name: ACCOUNTS[account].name,
			tenantId: 'tenant-1',
			employee: { id: ACCOUNTS[account].employeeId, organizationId: ORGANIZATION.id }
		}
	}) as unknown as IAuthResponse;

/** `/user/me`: the employee with its organization. */
const me = (account: Account): IUser =>
	({
		id: ACCOUNTS[account].id,
		name: ACCOUNTS[account].name,
		tenantId: 'tenant-1',
		employee: {
			id: ACCOUNTS[account].employeeId,
			organizationId: ORGANIZATION.id,
			organization: ORGANIZATION,
			allowScreenshotCapture: true
		}
	}) as unknown as IUser;

describe('GARD: another account signs in on the same computer', () => {
	let store: Store;
	let strategy: AuthStrategy;
	let userService: UserOrganizationService;
	let identity: SessionIdentityService;
	let http: { get: jest.Mock };
	let serverDown: boolean;

	beforeEach(() => {
		localStorage.clear();
		const appStore = new AppStore();
		const persistStore = new PersistStore();
		store = new Store(appStore, new AppQuery(appStore), persistStore, new PersistQuery(persistStore));

		// The server answers `/user/me` for the token the request carries: the one in the store at that moment.
		serverDown = false;
		http = {
			get: jest.fn(() =>
				defer(() => {
					if (serverDown) throw new Error('offline');
					const account = (Object.keys(ACCOUNTS) as Account[]).find(
						(key) => ACCOUNTS[key].id === tokenIdentity(store.token)?.userId
					);
					return of(me(account));
				})
			)
		};
		userService = new UserOrganizationService(
			null,
			new UserOrganizationCacheService(new StorageService(), store),
			http as any,
			store
		);
		strategy = new AuthStrategy({ doLogout: jest.fn(() => of(true)) } as any, store, { isElectron: false } as any);
		identity = new SessionIdentityService(store, userService);
		jest.spyOn(console, 'error').mockImplementation(() => undefined);
		jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		jest.spyOn(console, 'log').mockImplementation(() => undefined);
	});

	afterEach(() => {
		jest.restoreAllMocks();
		resetStores();
		localStorage.clear();
	});

	/** The time tracker as it loads the user after `timer_tracker_show` (the real `setTimerDetails`). */
	function timeTracker() {
		const instance = Object.create(TimeTrackerComponent.prototype);
		Object.assign(instance, {
			_store: store,
			_isOffline$: new BehaviorSubject(false),
			timeTrackerService: { getUserDetail: () => userService.detail() },
			electronService: { ipcRenderer: { send: jest.fn() } },
			userOrganization$: new BehaviorSubject(null),
			_permissions$: new BehaviorSubject([]),
			_weeklyLimit$: new BehaviorSubject(Infinity),
			_timeTrackerStatus: { status: jest.fn() },
			cdr: { markForCheck: jest.fn(), detectChanges: jest.fn() },
			_loggerService: { error: jest.fn(), warn: jest.fn(), info: jest.fn() }
		});
		return instance;
	}

	const signIn = (account: Account) => strategy.storeAuthenticationData(loginResponse(account));

	/** "Wyloguj się": `AuthStrategy.logout()`, then the time tracker's `afterLogout()` empties localStorage. */
	const signOut = async () => {
		await firstValueFrom(strategy.logout());
		localStorage.clear();
	};

	it('the office account signed in after an employee works as the office account (the reported fault)', async () => {
		signIn('worker');
		await timeTracker().setTimerDetails();
		expect(store.user.employee.id).toBe('employee-worker');

		await signOut();
		signIn('office');
		const tracker = timeTracker();
		await tracker.setTimerDetails();

		// What the requests carry (tasks, projects, counts, the time log on Start) and what the footer shows.
		expect(store.user.id).toBe('user-office');
		expect(store.user.employee.id).toBe('employee-office');
		expect(tracker.userData.name).toBe('Biuro GARD');
		expect(userMatchesToken(store.user, store.token)).toBe(true);
		expect(http.get).toHaveBeenCalledTimes(2); // asked again for the new account, not answered from the cache
	});

	it('sign-out leaves no user, employee, organization, tokens, selection or timer state', async () => {
		signIn('worker');
		await timeTracker().setTimerDetails();
		const projects = new ProjectSelectorStore();
		projects.update({ selected: { id: 'project-of-worker' }, data: [{ id: 'project-of-worker' }] } as any);

		await signOut();

		expect(store.user).toBeNull();
		expect(store.userId).toBeNull();
		expect(store.organizationId).toBeNull();
		expect(store.tenantId).toBeNull();
		expect(store.token).toBeNull();
		expect(store.refreshToken).toBeNull();
		expect(projects.getValue().selected).toBeNull();
		expect(projects.getValue().data).toEqual([]);
	});

	it('a sign-in over a session that never signed out also takes the new account (and drops the old selection)', async () => {
		signIn('worker');
		await timeTracker().setTimerDetails();
		const projects = new ProjectSelectorStore();
		projects.update({ selected: { id: 'project-of-worker' } } as any);

		signIn('office');
		await timeTracker().setTimerDetails();

		expect(store.user.employee.id).toBe('employee-office');
		expect(projects.getValue().selected).toBeNull();
	});

	describe('a profile left by 0.2.2: the user of one account, the token of another', () => {
		beforeEach(() => {
			signIn('office');
			store.user = me('worker'); // as read from window-state.json
		});

		it('is detected', () => {
			expect(identity.isConsistent).toBe(false);
		});

		it('is corrected from the server before the time tracker loads anything', async () => {
			await expect(identity.ensure()).resolves.toBe(true);

			expect(store.user.id).toBe('user-office');
			expect(store.user.employee.id).toBe('employee-office');
			expect(store.userId).toBe('user-office');
		});

		it('ends the session when the server cannot say who the token belongs to', async () => {
			serverDown = true;

			await expect(identity.ensure()).resolves.toBe(false);

			expect(store.user).toBeNull(); // nothing can be asked or started as the employee meanwhile
		});

		it('setTimerDetails alone replaces the stored user with the server one', async () => {
			await timeTracker().setTimerDetails();

			expect(store.user.employee.id).toBe('employee-office');
		});
	});

	it('a consistent session is left alone, with no request', async () => {
		signIn('office');

		await expect(identity.ensure()).resolves.toBe(true);

		expect(http.get).not.toHaveBeenCalled();
	});

	it('a token that says nothing about its user is not a mismatch', () => {
		expect(userMatchesToken(me('worker'), null)).toBe(true);
		expect(userMatchesToken(me('worker'), 'not-a-jwt')).toBe(true);
		expect(userMatchesToken(null, jwt('office'))).toBe(false);
		expect(userMatchesToken(me('worker'), jwt('office'))).toBe(false);
		expect(userMatchesToken(me('office'), jwt('office'))).toBe(true);
	});
});
