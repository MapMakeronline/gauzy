/**
 * GARD 0.2.6: the "Team" field and the tasks listed with a team chosen.
 *
 * - only the teams of the employee are offered, and a team chosen earlier that is of others is taken out;
 * - with a team, the tasks are the employee's AND the team's (it was the tasks that are both: "no tasks").
 *
 * The real stores and services are used; only the server (TimeTrackerService) and Electron are faked.
 */
import { TranslateService } from '@ngx-translate/core';
import { Store, ToastrNotificationService } from '../../services';
import { TimeTrackerService } from '../../time-tracker/time-tracker.service';
import { ProjectSelectorQuery } from './project-selector/+state/project-selector.query';
import { ProjectSelectorStore } from './project-selector/+state/project-selector.store';
import { TaskSelectorQuery } from './task-selector/+state/task-selector.query';
import { TaskSelectorService } from './task-selector/+state/task-selector.service';
import { TaskSelectorStore } from './task-selector/+state/task-selector.store';
import { TeamSelectorQuery } from './team-selector/+state/team-selector.query';
import { TeamSelectorService } from './team-selector/+state/team-selector.service';
import { TeamSelectorStore } from './team-selector/+state/team-selector.store';

const ME = 'emp-1';

interface FakeTask {
	id: string;
	title: string;
	status: string;
	/** the employees the task is assigned to */
	members: string[];
	/** the teams of the task */
	teams: string[];
	projectId?: string;
}

const TASKS: FakeTask[] = [
	// Mestwin's case: his task in a project, without a team
	{ id: 'INF-16', title: 'Infrastruktura', status: 'open', members: [ME], teams: [], projectId: 'infra' },
	{ id: 'BOTH', title: 'Mine and the team\'s', status: 'open', members: [ME], teams: ['mapmaker'] },
	{ id: 'SPR-5', title: 'Of the team, of another', status: 'open', members: ['emp-2'], teams: ['mapmaker'] },
	{ id: 'STU-2', title: 'Of the team, of nobody', status: 'open', members: [], teams: ['mapmaker'] },
	{ id: 'SPR-6', title: 'Of the team, done', status: 'done', members: ['emp-2'], teams: ['mapmaker'] },
	{ id: 'OTHER', title: 'Of another team', status: 'open', members: ['emp-2'], teams: ['urbanisci'] }
];

const TEAMS = [
	{ id: 'mapmaker', name: 'MapMaker', members: [{ id: 'row-1', employeeId: 'emp-2' }, { id: 'row-2', employeeId: ME }] },
	{ id: 'urbanisci', name: 'Urbaniści', members: [{ id: 'row-3', employeeId: 'emp-2' }] },
	{ id: 'biuro', name: 'Biuro GARD', members: [{ id: 'row-4', employeeId: ME }] }
];

function build(options: { teamTasksRefused?: boolean; teams?: any[] } = {}) {
	const paged = <T>(all: T[], page: number, take: number) => ({
		items: all.slice((page - 1) * take, page * take),
		total: all.length
	});
	const timeTracker = {
		getPaginatedTasks: jest.fn(async (req: any) => {
			if (options.teamTasksRefused && !req.employeeId) {
				throw new Error('403');
			}
			return paged(
				TASKS.filter((task) => !req.employeeId || task.members.includes(req.employeeId))
					.filter((task) => !req.organizationTeamId || task.teams.includes(req.organizationTeamId))
					.filter((task) => !req.projectId || task.projectId === req.projectId)
					.filter((task) => !req.id || task.id === req.id),
				req.skip,
				req.take
			);
		}),
		getTasksStatistics: jest.fn(async () => []),
		getPaginatedTeams: jest.fn(async (req: any) => paged(options.teams ?? TEAMS, req.skip, req.take))
	};
	const store = {
		organizationId: 'org-1',
		tenantId: 'tenant-1',
		isOffline: false,
		statuses: [],
		user: { employee: { id: ME } }
	} as unknown as Store;
	const toastr = { error: jest.fn(), success: jest.fn() } as unknown as ToastrNotificationService;
	const translate = { instant: (key: string) => key } as unknown as TranslateService;
	const tt = timeTracker as unknown as TimeTrackerService;
	const electron = { update: jest.fn(), refresh: jest.fn() } as any;

	const projectQuery = new ProjectSelectorQuery(new ProjectSelectorStore());
	const teamStore = new TeamSelectorStore();
	const teamQuery = new TeamSelectorQuery(teamStore);
	const taskStore = new TaskSelectorStore();
	const taskQuery = new TaskSelectorQuery(taskStore);
	const teamService = new TeamSelectorService(teamStore, teamQuery, projectQuery, tt, toastr, store, electron);
	const taskService = new TaskSelectorService(taskStore, taskQuery, projectQuery, teamQuery, tt, toastr, translate, store);
	return { timeTracker, teamStore, teamQuery, teamService, taskQuery, taskService, electron, toastr };
}

const ids = (rows: { id?: string }[]) => rows.map(({ id }) => id);

describe('GARD: the "Team" field offers the teams of the employee', () => {
	beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => undefined));
	afterEach(() => jest.restoreAllMocks());

	it('asks the server for the teams the employee is a member of', async () => {
		const { teamService, timeTracker } = build();

		await teamService.load();

		expect(timeTracker.getPaginatedTeams.mock.calls[0][0]).toMatchObject({ employeeId: ME, organizationId: 'org-1' });
	});

	it('a team that comes without the employee among its members is not offered', async () => {
		const { teamService, teamQuery } = build();

		await teamService.load();

		expect(ids(teamQuery.data)).toEqual(['mapmaker', 'biuro']);
		expect(teamQuery.total).toBe(2);
	});

	it('a team chosen earlier that is of others is taken out, here and in the saved settings', async () => {
		const { teamService, teamStore, teamQuery, electron } = build();
		teamStore.update({ selected: TEAMS[1] as any }); // "Urbaniści", kept from before

		await teamService.load();

		expect(teamQuery.selected).toBeNull();
		expect(electron.update).toHaveBeenCalledWith({ organizationTeamId: null });
	});

	it('a team of the employee stays chosen', async () => {
		const { teamService, teamStore, teamQuery, electron } = build();
		teamStore.update({ selected: TEAMS[0] as any });

		await teamService.load();

		expect(teamQuery.selectedId).toBe('mapmaker');
		expect(electron.update).not.toHaveBeenCalled();
	});
});

describe('GARD: the tasks listed with a team chosen', () => {
	beforeEach(() => jest.spyOn(console, 'warn').mockImplementation(() => undefined));
	afterEach(() => jest.restoreAllMocks());

	it('the employee\'s task without a team is listed with the team chosen (it was "no tasks")', async () => {
		const { taskService, taskQuery, teamStore } = build();
		teamStore.update({ selected: TEAMS[0] as any });

		await taskService.load();

		expect(ids(taskQuery.data)).toContain('INF-16');
	});

	it('the list is the employee\'s tasks and the team\'s open tasks, each once', async () => {
		const { taskService, taskQuery, teamStore } = build();
		teamStore.update({ selected: TEAMS[0] as any });

		await taskService.load();

		expect(ids(taskQuery.data)).toEqual(['INF-16', 'BOTH', 'SPR-5', 'STU-2']);
		// the pages count the employee's tasks, as without a team
		expect(taskQuery.total).toBe(2);
	});

	it('the two lists are asked apart: the employee\'s without the team, the team\'s whoever they are assigned to', async () => {
		const { taskService, timeTracker, teamStore } = build();
		teamStore.update({ selected: TEAMS[0] as any });

		await taskService.load();

		const asked = timeTracker.getPaginatedTasks.mock.calls.map(([req]) => ({
			employeeId: req.employeeId,
			organizationTeamId: req.organizationTeamId
		}));
		expect(asked).toEqual([
			{ employeeId: ME, organizationTeamId: undefined },
			{ employeeId: undefined, organizationTeamId: 'mapmaker' }
		]);
	});

	it('without a team: the employee\'s tasks only, one request, as before', async () => {
		const { taskService, taskQuery, timeTracker } = build();

		await taskService.load();

		expect(ids(taskQuery.data)).toEqual(['INF-16', 'BOTH']);
		expect(timeTracker.getPaginatedTasks).toHaveBeenCalledTimes(1);
	});

	it('the project chosen narrows both lists', async () => {
		const { taskService, taskQuery, teamStore } = build();
		teamStore.update({ selected: TEAMS[0] as any });

		await taskService.load({ projectId: 'infra' });

		expect(ids(taskQuery.data)).toEqual(['INF-16']);
	});

	it('the tasks of the team cannot be read: the employee\'s own are listed, without an error', async () => {
		const { taskService, taskQuery, teamStore, toastr } = build({ teamTasksRefused: true });
		teamStore.update({ selected: TEAMS[0] as any });

		await taskService.load();

		expect(ids(taskQuery.data)).toEqual(['INF-16', 'BOTH']);
		expect(toastr.error).not.toHaveBeenCalled();
	});

	it('starting the list over (another team) forgets the tasks of the team before', async () => {
		const { taskService, taskQuery, teamStore } = build();
		teamStore.update({ selected: TEAMS[0] as any });
		await taskService.load();

		teamStore.update({ selected: TEAMS[2] as any }); // "Biuro GARD": no tasks of its own
		taskService.resetPage();
		await taskService.load();

		expect(ids(taskQuery.data)).toEqual(['INF-16', 'BOTH']);
	});

	it('a task of the team that is not the employee\'s can be chosen by its id (a saved selection)', async () => {
		const { taskService, taskQuery, teamStore } = build();
		teamStore.update({ selected: TEAMS[0] as any });

		taskService.selected = 'SPR-5';
		await taskService.whenSelectedKnown();

		expect(taskQuery.selected).toMatchObject({ id: 'SPR-5', title: 'Of the team, of another' });
	});

	it('a task of another team is not offered by its id', async () => {
		const { taskService, taskQuery, teamStore } = build();
		teamStore.update({ selected: TEAMS[0] as any });

		taskService.selected = 'OTHER';
		await taskService.whenSelectedKnown();

		expect(taskQuery.selected).toBeNull();
	});
});
