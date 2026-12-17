import { of, throwError, firstValueFrom } from 'rxjs';
import { WorkspaceResetService } from './workspace-reset.service';

/**
 * [GARD] Switching the workspace from the top-left switcher.
 *
 * `POST /auth/switch-workspace` is refused (403) for every other tenant by the API's tenant guard, so the
 * switch signs in through the workspace list's token (`POST /auth/signin.workspace`) and only falls back
 * to the old route when the list has no token for that workspace.
 */
describe('WorkspaceResetService.switchWorkspace [GARD]', () => {
	const response = { user: { id: 'u2', tenantId: 't-gard' }, token: 'new', refresh_token: 'r' } as any;

	function setup(list: any) {
		const store = { preferredLanguage: 'pl' } as any;
		const auth = {
			getUserWorkspaces: jest.fn(() => of(list)),
			signinWorkspaceByToken: jest.fn(() => of(response)),
			switchWorkspace: jest.fn(() => of(response))
		};
		const toastr = { danger: jest.fn(), success: jest.fn() };
		const service = new WorkspaceResetService(store, auth as any, toastr as any, {} as any, {} as any);
		const apply = jest.spyOn(service as any, 'applyWorkspaceData').mockResolvedValue(undefined);
		return { service, auth, toastr, apply };
	}

	afterEach(() => jest.restoreAllMocks());

	it('signs in with the token of the chosen workspace and never calls switch-workspace', async () => {
		const { service, auth, apply } = setup({
			workspaces: [{ user: { email: 'biuro@biurogard.com', tenant: { id: 't-gard' } }, token: 'tok-g' }]
		});
		await expect(firstValueFrom(service.switchWorkspace('t-gard'))).resolves.toBe(response);
		expect(auth.getUserWorkspaces).toHaveBeenCalledWith(false);
		expect(auth.signinWorkspaceByToken).toHaveBeenCalledWith({ email: 'biuro@biurogard.com', token: 'tok-g' });
		expect(auth.switchWorkspace).not.toHaveBeenCalled();
		expect(apply).toHaveBeenCalledWith(response, 'pl', null);
	});

	it('falls back to switch-workspace when the list holds no token for that workspace', async () => {
		const { service, auth } = setup({ workspaces: [] });
		await firstValueFrom(service.switchWorkspace('t-gard'));
		expect(auth.signinWorkspaceByToken).not.toHaveBeenCalled();
		expect(auth.switchWorkspace).toHaveBeenCalledWith('t-gard');
	});

	it('shows the failure toast and rethrows when the sign-in fails', async () => {
		const { service, auth, toastr, apply } = setup({
			workspaces: [{ user: { email: 'a@b.pl', tenant: { id: 't-gard' } }, token: 'x' }]
		});
		auth.signinWorkspaceByToken.mockReturnValue(throwError(() => ({ status: 401 })) as any);
		await expect(firstValueFrom(service.switchWorkspace('t-gard'))).rejects.toEqual({ status: 401 });
		expect(toastr.danger).toHaveBeenCalledWith('WORKSPACES.SWITCH.WORKSPACE_FAILED');
		expect(apply).not.toHaveBeenCalled();
	});
});
