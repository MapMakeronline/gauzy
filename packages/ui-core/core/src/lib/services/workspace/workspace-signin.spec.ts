import { workspaceSigninFor } from './workspace-signin';

/** [GARD] The workspace switch goes through the list's sign-in token (switch-workspace answers 403). */
describe('workspaceSigninFor', () => {
	const list = {
		workspaces: [
			{ user: { email: 'biuro@biurogard.com', tenant: { id: 't-mapmaker', name: 'MapMaker' } }, token: 'tok-m' },
			{ user: { email: 'biuro@biurogard.com', tenant: { id: 't-gard', name: 'Biuro GARD' } }, token: 'tok-g' }
		]
	} as any;

	it('returns the e-mail and the token of the asked workspace', () => {
		expect(workspaceSigninFor(list, 't-gard')).toEqual({ email: 'biuro@biurogard.com', token: 'tok-g' });
		expect(workspaceSigninFor(list, 't-mapmaker')).toEqual({ email: 'biuro@biurogard.com', token: 'tok-m' });
	});

	it('returns null for a workspace that is not in the list', () => {
		expect(workspaceSigninFor(list, 't-other')).toBeNull();
	});

	it('returns null without a tenant id or without a list', () => {
		expect(workspaceSigninFor(list, '')).toBeNull();
		expect(workspaceSigninFor(list, null)).toBeNull();
		expect(workspaceSigninFor(null, 't-gard')).toBeNull();
		expect(workspaceSigninFor({} as any, 't-gard')).toBeNull();
		expect(workspaceSigninFor({ workspaces: 'x' } as any, 't-gard')).toBeNull();
	});

	it('returns null when the entry has no token or no e-mail', () => {
		const broken = {
			workspaces: [
				{ user: { email: 'a@b.pl', tenant: { id: 't1' } }, token: '' },
				{ user: { tenant: { id: 't2' } }, token: 'x' },
				null
			]
		} as any;
		expect(workspaceSigninFor(broken, 't1')).toBeNull();
		expect(workspaceSigninFor(broken, 't2')).toBeNull();
	});

	it('leaves an account with two-factor authentication to the login screen', () => {
		const twoFactor = {
			workspaces: [{ user: { email: 'a@b.pl', tenant: { id: 't1' } }, token: 'x', twoFactorRequired: true }]
		} as any;
		expect(workspaceSigninFor(twoFactor, 't1')).toBeNull();
	});
});
