import { IUserSigninWorkspaceResponse } from '@gauzy/contracts';

/** What `POST /auth/signin.workspace` needs to open one workspace. */
export interface WorkspaceSigninInput {
	email: string;
	token: string;
}

/**
 * [GARD] The sign-in for `tenantId` out of the caller's own workspace list (`GET /auth/workspaces`).
 *
 * Why the switch goes this way: `POST /auth/switch-workspace` is answered 403 "Forbidden resource" for EVERY
 * other tenant. Its body names the TARGET tenant (`{ tenantId }`), and `TenantPermissionGuard` →
 * `TenantBaseGuard.statesAnotherTenant()` refuses any request whose body names a tenant other than the
 * caller's — so the route can only ever "switch" to the tenant the caller is already in. That is an API
 * bug (the guard is right in general; this route needs an exemption) and is reported for the backend.
 * The workspace list hands out, per workspace, a short-lived sign-in token that the public
 * `POST /auth/signin.workspace` exchanges for a session — the same path the multi-workspace login screen
 * uses — and that route is not behind the tenant guard.
 *
 * @returns The e-mail + token pair, or `null` when the list has no usable entry for that tenant (none, no token,
 *   or the account asks for a two-factor code).
 */
export function workspaceSigninFor(
	response: Partial<IUserSigninWorkspaceResponse> | null | undefined,
	tenantId: string | null | undefined
): WorkspaceSigninInput | null {
	if (!tenantId) {
		return null;
	}
	const workspaces = Array.isArray(response?.workspaces) ? response.workspaces : [];
	const match = workspaces.find((workspace) => workspace?.user?.tenant?.id === tenantId);
	const email = match?.user?.email;
	const token = match?.token;
	// An account behind two-factor authentication needs its code first: that is the login screen's job.
	if (!email || !token || match?.twoFactorRequired) {
		return null;
	}
	return { email, token };
}
