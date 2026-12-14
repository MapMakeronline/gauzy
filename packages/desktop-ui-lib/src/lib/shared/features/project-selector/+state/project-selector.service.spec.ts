import { ClientSelectorQuery } from '../../client-selector/+state/client-selector.query';
import { ClientSelectorStore } from '../../client-selector/+state/client-selector.store';
import { TeamSelectorQuery } from '../../team-selector/+state/team-selector.query';
import { TeamSelectorStore } from '../../team-selector/+state/team-selector.store';
import { ProjectSelectorQuery } from './project-selector.query';
import { ProjectSelectorService } from './project-selector.service';
import { ProjectSelectorStore } from './project-selector.store';

/** What the project list asks the API for: the team never narrows it, a typed search holds for its next pages. */
describe('ProjectSelectorService.load', () => {
	let getPaginatedProjects: jest.Mock;
	let teamStore: TeamSelectorStore;
	let clientStore: ClientSelectorStore;
	let projectStore: ProjectSelectorStore;
	let service: ProjectSelectorService;

	beforeEach(() => {
		getPaginatedProjects = jest.fn().mockResolvedValue({ items: [{ id: 'p-1', name: 'A' }], total: 40 });
		teamStore = new TeamSelectorStore();
		clientStore = new ClientSelectorStore();
		projectStore = new ProjectSelectorStore();
		const store = {
			organizationId: 'org-1',
			tenantId: 'tenant-1',
			isOffline: false,
			user: { employee: { id: 'emp-1' } }
		};
		service = new ProjectSelectorService(
			projectStore,
			new ProjectSelectorQuery(projectStore),
			new ClientSelectorQuery(clientStore),
			new TeamSelectorQuery(teamStore),
			{ getPaginatedProjects } as any,
			store as any,
			{ error: jest.fn(), success: jest.fn() } as any,
			{ instant: (key: string) => key } as any
		);
	});

	const lastRequest = () => getPaginatedProjects.mock.calls.at(-1)[0];

	it('does not narrow the projects to the chosen team', async () => {
		teamStore.update({ data: [{ id: 'team-1' } as any] });
		teamStore.updateSelected('team-1');

		await service.load({ organizationTeamId: 'team-2' });

		expect(lastRequest().organizationTeamId).toBeUndefined();
		expect(lastRequest()).toEqual(expect.objectContaining({ organizationId: 'org-1', employeeId: 'emp-1' }));
	});

	it('narrows them to the chosen client, unless the caller states its own', async () => {
		clientStore.update({ data: [{ id: 'client-1' } as any] });
		clientStore.updateSelected('client-1');

		await service.load();
		expect(lastRequest().organizationContactId).toBe('client-1');

		await service.load({ organizationContactId: null });
		expect(lastRequest().organizationContactId).toBeNull();
	});

	it('keeps a typed search for the next pages, until the search ends', async () => {
		await service.load({ searchTerm: 'Prog' });
		expect(lastRequest().name).toBe('Prog');

		projectStore.next();
		await service.load();
		expect(lastRequest()).toEqual(expect.objectContaining({ name: 'Prog', skip: 2 }));

		service.resetPage();
		await service.load({ searchTerm: null });
		expect(lastRequest().name).toBeNull();
	});
});
