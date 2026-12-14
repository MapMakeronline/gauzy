import { Injectable } from '@angular/core';
import { IUser } from '@gauzy/contracts';
import { Store } from '../../services/store.service';
import { UserOrganizationService } from '../../time-tracker/organization-selector/user-organization.service';
import { clearUserSessionData, tokenIdentity, userMatchesToken } from './session-data';

/**
 * GARD: the user in the store must be the one the token was issued to.
 *
 * The time tracker asks the server with the employee id of the stored user and the stored token. When the two are of
 * different accounts (a `window-state.json` left by Timer GARD 0.2.2 after a change of account, or any later fault),
 * an administrator's token would let time be written to somebody else's employee. Checked before the time tracker
 * loads anything.
 */
@Injectable({ providedIn: 'root' })
export class SessionIdentityService {
	constructor(
		private readonly _store: Store,
		private readonly _userOrganizationService: UserOrganizationService
	) {}

	/** Is the stored user the account of the stored token? */
	public get isConsistent(): boolean {
		return userMatchesToken(this._store.user, this._store.token);
	}

	/**
	 * Make the stored user the account of the stored token.
	 *
	 * On a mismatch everything kept for the wrong user is dropped and the token's own user is read from the server
	 * (`/user/me`, not from a cache).
	 *
	 * @returns `false` when they still differ (no connection, or the server answered for another account): the caller
	 * must not go on with this session.
	 */
	public async ensure(): Promise<boolean> {
		if (this.isConsistent) {
			return true;
		}

		const identity = tokenIdentity(this._store.token);
		console.error(
			'[SessionIdentity] The stored user is not the account of the token. Stored user:',
			this._store.user?.id ?? null,
			'token user:',
			identity?.userId ?? null
		);

		clearUserSessionData();
		this._store.user = null;
		this._store.selectedOrganization = null;
		this._store.userRolePermissions = [];

		let user: IUser | null = null;
		try {
			user = await this._userOrganizationService.detail();
		} catch (error) {
			console.error('[SessionIdentity] The user of the token could not be read from the server:', error);
		}

		if (!user?.employee || !userMatchesToken(user, this._store.token)) {
			return false;
		}

		this._store.userId = user.id;
		this._store.tenantId = user.tenantId ?? this._store.tenantId;
		this._store.organizationId = user.employee.organizationId ?? this._store.organizationId;
		this._store.user = user;
		return true;
	}
}
