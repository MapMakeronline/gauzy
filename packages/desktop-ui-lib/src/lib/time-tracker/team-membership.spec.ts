/**
 * GARD 0.2.6: choosing a team ended in "An error occurred while updating the active task" (403), and a team of
 * others must not be offered or kept.
 */
import { membershipOf, isTeamOfAnother, teamsOfEmployee } from './team-membership';
import { TimeTrackerComponent } from './time-tracker.component';

const ME = 'employee-me';
const member = (id: string, employeeId: string, extra: Record<string, unknown> = {}) => ({ id, employeeId, ...extra });
const team = (id: string, members?: any[]) => ({ id, name: id, ...(members ? { members } : {}) }) as any;

describe('GARD: the teams of the employee (team-membership)', () => {
	it('finds the membership row of the employee, not the one of somebody else', () => {
		const mapmaker = team('MapMaker', [member('row-1', 'employee-other'), member('row-2', ME)]);

		expect(membershipOf(mapmaker, ME)?.id).toBe('row-2');
	});

	it('reads the employee from the nested employee when the row came without `employeeId`', () => {
		const mapmaker = team('MapMaker', [{ id: 'row-9', employee: { id: ME } }]);

		expect(membershipOf(mapmaker, ME)?.id).toBe('row-9');
	});

	it('a membership that is deactivated or archived is no membership', () => {
		expect(membershipOf(team('A', [member('row-1', ME, { isActive: false })]), ME)).toBeNull();
		expect(membershipOf(team('B', [member('row-1', ME, { isArchived: true })]), ME)).toBeNull();
		expect(membershipOf(team('C', [member('row-1', ME, { isActive: true, isArchived: false })]), ME)?.id).toBe('row-1');
	});

	it('no employee, no team, or a team without its members: no membership', () => {
		expect(membershipOf(team('A', [member('row-1', ME)]), null)).toBeNull();
		expect(membershipOf(null, ME)).toBeNull();
		expect(membershipOf(team('A'), ME)).toBeNull();
	});

	it('a team is of another only when its members are known and the employee is not among them', () => {
		expect(isTeamOfAnother(team('Urbaniści', [member('row-1', 'employee-other')]), ME)).toBe(true);
		expect(isTeamOfAnother(team('Biuro GARD', [member('row-1', ME)]), ME)).toBe(false);
		expect(isTeamOfAnother(team('unknown members'), ME)).toBe(false);
		expect(isTeamOfAnother(team('Urbaniści', []), ME)).toBe(true);
	});

	it('offers only the teams of the employee, in the same order', () => {
		const teams = [
			team('Urbaniści', [member('row-1', 'employee-other')]),
			team('Biuro GARD', [member('row-2', ME)]),
			team('MapMaker', [member('row-3', 'employee-other'), member('row-4', ME, { isActive: false })]),
			team('Zarząd', [member('row-5', 'employee-other'), member('row-6', ME)])
		];

		expect(teamsOfEmployee(teams, ME).map(({ id }) => id)).toEqual(['Biuro GARD', 'Zarząd']);
		expect(teamsOfEmployee(null, ME)).toEqual([]);
	});
});

describe('GARD: TimeTrackerComponent.updateOrganizationTeamEmployee (the active task of the team)', () => {
	function component(selectedTeam: any) {
		const updateOrganizationTeamEmployee = jest.fn(async () => undefined);
		const instance = Object.create(TimeTrackerComponent.prototype);
		Object.assign(instance, {
			hasActiveTaskPermissions: true,
			timeTrackerService: { updateOrganizationTeamEmployee },
			taskSelectorService: { selectedId: 'task-1', selected: { id: 'task-1' } },
			teamSelectorService: { selectedId: selectedTeam?.id ?? null, selected: selectedTeam },
			_store: { organizationId: 'org-1', tenantId: 'tenant-1', user: { employee: { id: ME } } },
			_loggerService: { error: jest.fn() }
		});
		return { instance, updateOrganizationTeamEmployee };
	}

	it('names the membership of the employee, not the employee (the server answered 403 to the employee id)', async () => {
		const { instance, updateOrganizationTeamEmployee } = component(
			team('MapMaker', [member('row-1', 'employee-other'), member('row-2', ME)])
		);

		await instance.updateOrganizationTeamEmployee();

		expect(updateOrganizationTeamEmployee).toHaveBeenCalledTimes(1);
		expect(updateOrganizationTeamEmployee).toHaveBeenCalledWith('row-2', {
			activeTaskId: 'task-1',
			tenantId: 'tenant-1',
			organizationId: 'org-1',
			organizationTeamId: 'MapMaker'
		});
	});

	it('asks nothing for a team the employee is not a member of (no 403)', async () => {
		const { instance, updateOrganizationTeamEmployee } = component(
			team('Urbaniści', [member('row-1', 'employee-other')])
		);

		await instance.updateOrganizationTeamEmployee();

		expect(updateOrganizationTeamEmployee).not.toHaveBeenCalled();
		expect(instance._loggerService.error).not.toHaveBeenCalled();
	});
});
