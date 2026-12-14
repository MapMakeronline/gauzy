/**
 * GARD: the client -> project -> team -> task selection of the timer, in the main window and in the change dialog
 * of a running timer. Each test names a fault found in the review of 2026-12-11 and checks the behaviour that
 * replaced it.
 *
 * The real stores, services, selector components and the change dialog are used; only the server
 * (TimeTrackerService), Electron and the dialog shell are faked.
 */
import { FormControl } from '@angular/forms';
import { TranslateService } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { Store, ToastrNotificationService } from '../../services';
import { TimeTrackerQuery } from '../../time-tracker/+state/time-tracker.query';
import { IgnitionState, TimeTrackerStore } from '../../time-tracker/+state/time-tracker.store';
import { TimeTrackerService } from '../../time-tracker/time-tracker.service';
import { TimerTrackerChangeDialogComponent } from '../../time-tracker/timer-tracker-change-dialog/timer-tracker-change-dialog.component';
import { ClientSelectorQuery } from './client-selector/+state/client-selector.query';
import { ClientSelectorService } from './client-selector/+state/client-selector.service';
import { ClientSelectorStore } from './client-selector/+state/client-selector.store';
import { NoteService } from './note/+state/note.service';
import { NoteSelectorQuery } from './note/+state/note-selector.query';
import { NoteSelectorStore } from './note/+state/note-selector.store';
import { ProjectSelectorQuery } from './project-selector/+state/project-selector.query';
import { ProjectSelectorService } from './project-selector/+state/project-selector.service';
import { ProjectSelectorStore } from './project-selector/+state/project-selector.store';
import { ProjectSelectorComponent } from './project-selector/project-selector.component';
import { TaskSelectorQuery } from './task-selector/+state/task-selector.query';
import { TaskSelectorService } from './task-selector/+state/task-selector.service';
import { TASK_PAGE_SIZE, TaskSelectorStore } from './task-selector/+state/task-selector.store';
import { TaskSelectorComponent } from './task-selector/task-selector.component';
import { TeamSelectorQuery } from './team-selector/+state/team-selector.query';
import { TeamSelectorService } from './team-selector/+state/team-selector.service';
import { TeamSelectorStore } from './team-selector/+state/team-selector.store';
import { TimeTrackerFormService } from './time-tracker-form/time-tracker-form.service';

interface FakeTask {
	id: string;
	title: string;
	projectId: string;
	status: string;
}

/** Lets every pending promise chain (loads, concatMap queues) run to the end. */
async function settle(): Promise<void> {
	for (let i = 0; i < 30; i++) {
		await new Promise((resolve) => setTimeout(resolve, 0));
	}
}

function tasksOf(projectId: string, prefix: string, count: number, doneIndexes: number[] = []): FakeTask[] {
	return Array.from({ length: count }, (_, i) => ({
		id: `${prefix}${i + 1}`,
		title: `${prefix}-task-${i + 1}`,
		projectId,
		status: doneIndexes.includes(i + 1) ? 'done' : 'open'
	}));
}

function build(
	tasks: FakeTask[],
	projects: { id: string; name: string }[],
	teams: { id: string }[] = [],
	pageSize = 10
) {
	const paged = <T>(all: T[], page: number, take: number) => ({
		items: all.slice((page - 1) * take, page * take),
		total: all.length
	});
	const timeTracker = {
		getPaginatedTasks: jest.fn(async (req: any) =>
			paged(
				tasks
					.filter((task) => !req.projectId || task.projectId === req.projectId)
					.filter((task) => !req.id || task.id === req.id)
					.filter((task) => !req.searchTerm || task.title.includes(req.searchTerm)),
				req.skip,
				req.take
			)
		),
		getTasksStatistics: jest.fn(async () => []),
		getPaginatedProjects: jest.fn(async (req: any) =>
			paged(
				projects
					.filter((project) => !req.name || project.name.includes(req.name))
					.filter((project) => !req.id || project.id === req.id),
				req.skip,
				req.take
			)
		),
		getPaginatedTeams: jest.fn(async (req: any) => paged(teams, req.skip, req.take)),
		getPaginatedClients: jest.fn(async () => ({ items: [], total: 0 }))
	};
	const store = {
		organizationId: 'org-1',
		tenantId: 'tenant-1',
		isOffline: false,
		statuses: [],
		selectedOrganization: {},
		user: { employee: { id: 'emp-1' } }
	} as unknown as Store;
	const toastr = { error: jest.fn(), success: jest.fn() } as unknown as ToastrNotificationService;
	const translate = { instant: (key: string) => key } as unknown as TranslateService;
	const tt = timeTracker as unknown as TimeTrackerService;

	const clientStore = new ClientSelectorStore();
	const clientQuery = new ClientSelectorQuery(clientStore);
	const projectStore = new ProjectSelectorStore();
	const projectQuery = new ProjectSelectorQuery(projectStore);
	const teamStore = new TeamSelectorStore();
	const teamQuery = new TeamSelectorQuery(teamStore);
	const taskStore = new TaskSelectorStore();
	// The paging tests below are written for pages of 10 tasks; the timer takes 50 (`TASK_PAGE_SIZE`, see the
	// tests of the real page size at the end).
	taskStore.update({ limit: pageSize });
	const taskQuery = new TaskSelectorQuery(taskStore);

	const clientService = new ClientSelectorService(clientStore, clientQuery, tt, null, null, store, toastr, translate);
	const projectService = new ProjectSelectorService(
		projectStore,
		projectQuery,
		clientQuery,
		teamQuery,
		tt,
		store,
		toastr,
		translate
	);
	const teamService = new TeamSelectorService(teamStore, teamQuery, projectQuery, tt, toastr, store);
	const taskService = new TaskSelectorService(
		taskStore,
		taskQuery,
		projectQuery,
		teamQuery,
		tt,
		toastr,
		translate,
		store
	);
	const timeTrackerStore = new TimeTrackerStore();
	const timeTrackerQuery = new TimeTrackerQuery(timeTrackerStore);
	const noteStore = new NoteSelectorStore();
	const noteService = new NoteService(new NoteSelectorQuery(noteStore), noteStore, timeTrackerQuery);
	const electron = { update: jest.fn(), refresh: jest.fn() } as any;
	const formService = new TimeTrackerFormService(
		clientService,
		projectService,
		teamService,
		taskService,
		noteService,
		electron
	);

	/** A selector as rendered in a window: `inForm` is the one inside the change dialog (formControlName). */
	const projectSelector = (inForm = false) => {
		const component = new ProjectSelectorComponent(
			electron,
			projectStore,
			projectQuery,
			projectService,
			taskService,
			teamService,
			timeTrackerQuery
		);
		if (inForm) component.writeValue(projectQuery.selectedId);
		component.ngOnInit();
		return component;
	};
	const taskSelector = (inForm = false) => {
		const component = new TaskSelectorComponent(electron, taskStore, taskQuery, timeTrackerQuery, taskService);
		if (inForm) component.writeValue(taskQuery.selectedId);
		component.ngOnInit();
		return component;
	};
	const dialogRef = { close: jest.fn() };
	/**
	 * The change dialog with its project and task selectors, bound to the form the way `formControlName` binds
	 * them: the form writes its value to the selector, the selector reports the user's pick to the form.
	 */
	const openDialog = () => {
		const dialog = new TimerTrackerChangeDialogComponent(
			dialogRef as any,
			timeTrackerStore,
			timeTrackerQuery,
			formService,
			projectService,
			teamService,
			taskService,
			clientService,
			store
		);
		dialog.ngOnInit();
		const bind = (component: ProjectSelectorComponent | TaskSelectorComponent, name: string) => {
			const control = dialog.form.get(name) as FormControl;
			component.ngOnInit();
			component.writeValue(control.value);
			component.registerOnChange((value: string) => control.setValue(value, { emitModelToViewChange: false }));
			component.registerOnTouched(() => undefined);
			control.registerOnChange((value: string) => component.writeValue(value));
			return component;
		};
		const project = bind(
			new ProjectSelectorComponent(
				electron,
				projectStore,
				projectQuery,
				projectService,
				taskService,
				teamService,
				timeTrackerQuery
			),
			'projectId'
		) as ProjectSelectorComponent;
		const task = bind(
			new TaskSelectorComponent(electron, taskStore, taskQuery, timeTrackerQuery, taskService),
			'taskId'
		) as TaskSelectorComponent;
		/** The dialog closes: Angular destroys it and its selectors. */
		const close = () => {
			project.ngOnDestroy();
			task.ngOnDestroy();
			dialog.ngOnDestroy();
		};
		return { dialog, project, task, close };
	};

	return {
		timeTracker,
		store,
		projectStore,
		projectQuery,
		projectService,
		teamStore,
		teamService,
		taskStore,
		taskQuery,
		taskService,
		formService,
		timeTrackerStore,
		timeTrackerQuery,
		electron,
		projectSelector,
		taskSelector,
		openDialog,
		dialogRef
	};
}

const PROJECT_A = { id: 'pA', name: '08_USTKA' };
const PROJECT_B = { id: 'pB', name: '174_PLATEROWKA' };

const projectIdsListed = (h: ReturnType<typeof build>) => [
	...new Set(h.taskQuery.data.map((task: any) => task.projectId))
];
/** What the server was asked for tasks, as `project:page` (and `:term` when searching). */
const asked = (h: ReturnType<typeof build>) =>
	h.timeTracker.getPaginatedTasks.mock.calls.map(
		([req]) => `${req.projectId}:${req.skip}${req.searchTerm ? ':' + req.searchTerm : ''}`
	);

/** Main window with project A and its task `taskId` chosen, timer running, change dialog about to open. */
async function running(h: ReturnType<typeof build>, taskId = 'a1') {
	const project = h.projectSelector();
	const task = h.taskSelector();
	await h.projectService.load();
	project.change('pA');
	await settle();
	task.change(taskId);
	await settle();
	h.timeTrackerStore.update({ isEditing: true, ignition: { state: IgnitionState.STARTED } });
	return { project, task };
}

describe('GARD: client -> project -> team -> task selection', () => {
	describe('main window, timer stopped: the project and the task are of one project', () => {
		it('picking another project takes back the task of the old project, here and in the main process', async () => {
			const h = build([...tasksOf('pA', 'a', 4), ...tasksOf('pB', 'b', 4)], [PROJECT_A, PROJECT_B]);
			const project = h.projectSelector();
			const task = h.taskSelector();
			await h.projectService.load();
			project.change('pA');
			await settle();
			task.change('a1');
			await settle();
			h.electron.update.mockClear();

			project.change('pB');
			await settle();

			expect(projectIdsListed(h)).toEqual(['pB']);
			// what START_TIMER / toggleApiStart read
			expect(h.formService.getState()).toMatchObject({ projectId: 'pB', taskId: '' });
			expect(h.electron.update).toHaveBeenCalledWith({ projectId: 'pB', taskId: null });
		});

		it('picking the same project again keeps its task', async () => {
			const h = build([...tasksOf('pA', 'a', 4), ...tasksOf('pB', 'b', 4)], [PROJECT_A, PROJECT_B]);
			const project = h.projectSelector();
			const task = h.taskSelector();
			await h.projectService.load();
			project.change('pA');
			await settle();
			task.change('a1');
			await settle();

			project.change('pA');
			await settle();

			expect(h.formService.getState()).toMatchObject({ projectId: 'pA', taskId: 'a1' });
		});

		it('a pair of two projects left over (an older version) is taken back before a start', async () => {
			const h = build([...tasksOf('pA', 'a', 4), ...tasksOf('pB', 'b', 4)], [PROJECT_A, PROJECT_B]);
			await h.projectService.load();
			// as restored from the disk: project B with a task of A
			h.projectStore.update({ selected: PROJECT_B as any });
			h.taskStore.update({ selected: { id: 'a1', title: 'a-task-1', projectId: 'pA' } as any });
			expect(h.formService.isTaskOfProject).toBe(false);

			await expect(h.formService.dropTaskOfAnotherProject()).resolves.toBe(true);

			expect(h.formService.getState()).toMatchObject({ projectId: 'pB', taskId: '' });
			expect(h.electron.update).toHaveBeenCalledWith({ taskId: null });
			// nothing more to take back
			await expect(h.formService.dropTaskOfAnotherProject()).resolves.toBe(false);
		});

		it('a task picked with no project chosen stays (the server takes the project from the task)', async () => {
			const h = build(tasksOf('pA', 'a', 4), [PROJECT_A]);
			h.taskStore.update({ selected: { id: 'a1', projectId: 'pA' } as any });

			await expect(h.formService.dropTaskOfAnotherProject()).resolves.toBe(false);
			expect(h.taskService.selectedId).toBe('a1');
		});

		it('clearing the project lists the tasks from the start (no leftovers of the project before)', async () => {
			const h = build([...tasksOf('pA', 'a', 4), ...tasksOf('pB', 'b', 4)], [PROJECT_A, PROJECT_B]);
			const project = h.projectSelector();
			h.taskSelector();
			await h.projectService.load();
			project.change('pA');
			await settle();
			h.timeTracker.getPaginatedTasks.mockClear();

			h.projectService.selected = null; // what the refresh after "clear" does
			await settle();

			expect(asked(h)).toEqual(['null:1']);
			expect(projectIdsListed(h).sort()).toEqual(['pA', 'pB']); // every task of the employee, one page
		});
	});

	describe('change dialog while the timer runs: only the tasks of the project chosen in the dialog', () => {
		it('the task list was scrolled (page 2), then a project is picked: only the new project is asked for', async () => {
			const h = build([...tasksOf('pA', 'a', 25), ...tasksOf('pB', 'b', 25)], [PROJECT_A, PROJECT_B]);
			await running(h);
			const d = h.openDialog();
			await settle();
			d.task.onScrollToEnd(); // the user looks through the tasks first: page 2
			await settle();
			h.timeTracker.getPaginatedTasks.mockClear();

			d.project.change('pB');
			await settle();

			expect(asked(h)).toEqual(['pB:1']);
			expect(projectIdsListed(h)).toEqual(['pB']);
		});

		it('scrolling the task list after picking project B loads page 2 of project B', async () => {
			const h = build([...tasksOf('pA', 'a', 25), ...tasksOf('pB', 'b', 25)], [PROJECT_A, PROJECT_B]);
			await running(h);
			const d = h.openDialog();
			await settle();
			d.project.change('pB');
			await settle();
			h.timeTracker.getPaginatedTasks.mockClear();

			d.task.onScrollToEnd();
			await settle();

			expect(new Set(asked(h))).toEqual(new Set(['pB:2']));
			expect(projectIdsListed(h)).toEqual(['pB']);
			expect(h.taskQuery.data).toHaveLength(20);
		});

		it('closed tasks in the CURRENT project (pages pulled in by themselves) do not bring it back after B is picked', async () => {
			const h = build([...tasksOf('pA', 'a', 25, [2]), ...tasksOf('pB', 'b', 25)], [PROJECT_A, PROJECT_B]);
			await running(h);
			const d = h.openDialog();
			await settle();
			h.timeTracker.getPaginatedTasks.mockClear();

			d.project.change('pB');
			await settle();

			expect(asked(h)).toEqual(['pB:1']);
			expect(projectIdsListed(h)).toEqual(['pB']);
		});

		it('a closed task on the first page of the NEW project pulls in page 2 of the new project', async () => {
			// project A: all open, never scrolled. Project B: task 3 is done, 15 tasks.
			const h = build([...tasksOf('pA', 'a', 25), ...tasksOf('pB', 'b', 15, [3])], [PROJECT_A, PROJECT_B]);
			await running(h);
			const d = h.openDialog();
			await settle();
			h.timeTracker.getPaginatedTasks.mockClear();

			d.project.change('pB');
			await settle();

			expect(asked(h)).toEqual(['pB:1', 'pB:2']);
			expect(projectIdsListed(h)).toEqual(['pB']);
			expect(h.taskQuery.data).toHaveLength(14); // all the open tasks of B
		});

		it('a search in the dialog task list searches the project picked in the dialog, on every page', async () => {
			jest.useFakeTimers();
			try {
				const h = build(
					[...tasksOf('pA', 'a', 25), ...tasksOf('pB', 'b', 25, [2])],
					[PROJECT_A, PROJECT_B]
				);
				const project = h.projectSelector();
				h.taskSelector();
				await h.projectService.load();
				project.change('pA');
				await jest.runAllTimersAsync();
				h.timeTrackerStore.update({ isEditing: true, ignition: { state: IgnitionState.STARTED } });
				const d = h.openDialog();
				d.project.change('pB');
				await jest.runAllTimersAsync();
				h.timeTracker.getPaginatedTasks.mockClear();

				d.task.search$.next('task');
				await jest.advanceTimersByTimeAsync(400);
				await jest.runAllTimersAsync();

				// page 1 lost a closed task, so page 2 follows: same project, same search
				expect(asked(h)).toEqual(['pB:1:task', 'pB:2:task']);
				expect(projectIdsListed(h)).toEqual(['pB']);
			} finally {
				jest.useRealTimers();
			}
		});
	});

	describe('change dialog: the task follows the project', () => {
		// (0.2.2: a task is always required, `ALWAYS_REQUIRE_TASK`, so Apply waits for a task of the new project)
		it('changing the project empties the task field; Apply never restarts with a task of the old project', async () => {
			const h = build([...tasksOf('pA', 'a', 25), ...tasksOf('pB', 'b', 15, [3])], [PROJECT_A, PROJECT_B]);
			const main = await running(h);
			main.task.onScrollToEnd();
			await settle();
			main.task.change('a12'); // a task on A's second page
			await settle();
			const d = h.openDialog();
			await settle();
			expect(await firstValueFrom(d.task.selectedId$)).toBe('a12');

			d.project.change('pB');
			await settle();

			expect(d.dialog.form.value).toMatchObject({ projectId: 'pB', taskId: null });
			expect(await firstValueFrom(d.task.selectedId$)).toBeNull(); // the field shows no task
			expect((await firstValueFrom(d.task.items$)).map((task: any) => task.projectId)).not.toContain('pA');

			d.dialog.applyChanges();
			expect(h.timeTrackerQuery.ignition.state).toBe(IgnitionState.STARTED); // nothing is sent without a task

			d.task.change('b2');
			await settle();
			d.dialog.applyChanges();
			const { state, data } = h.timeTrackerQuery.ignition;
			expect(state).toBe(IgnitionState.RESTARTING);
			// what TimeTrackerComponent does on RESTARTING before silentRestart() reads the selectors
			h.formService.setState(data);
			expect(h.formService.getState()).toMatchObject({ projectId: 'pB', taskId: 'b2' });
		});

		it('GARD: Apply with nothing changed does nothing to the running time log and closes the dialog', async () => {
			const h = build(tasksOf('pA', 'a', 4), [PROJECT_A]);
			await running(h);
			const d = h.openDialog();
			await settle();
			const before = h.timeTrackerQuery.ignition;

			d.dialog.applyChanges();

			// (it used to go to RESTARTING: the time log ended and a new one began on the same task)
			expect(h.timeTrackerQuery.ignition.state).toBe(IgnitionState.STARTED);
			expect(h.timeTrackerQuery.ignition).toEqual(before);
			expect(h.dialogRef.close).toHaveBeenCalledTimes(1);

			// a real change still restarts
			d.task.change('a2');
			await settle();
			d.dialog.applyChanges();
			expect(h.timeTrackerQuery.ignition.state).toBe(IgnitionState.RESTARTING);
			expect(h.timeTrackerQuery.ignition.data.taskId).toBe('a2');
		});

		it('with "task required" Apply waits until a task of the new project is chosen', async () => {
			const h = build([...tasksOf('pA', 'a', 4), ...tasksOf('pB', 'b', 4)], [PROJECT_A, PROJECT_B]);
			(h.store as any).selectedOrganization = { requireProject: true, requireTask: true };
			await running(h);
			const d = h.openDialog();
			await settle();

			d.project.change('pB');
			await settle();
			expect(d.dialog.form.invalid).toBe(true);
			d.dialog.applyChanges();
			expect(h.timeTrackerQuery.ignition.state).toBe(IgnitionState.STARTED);

			d.task.change('b2');
			expect(d.dialog.form.invalid).toBe(false);
		});

		it('after Apply the main window shows the project and task that were applied, and lists that project', async () => {
			const h = build([...tasksOf('pA', 'a', 4), ...tasksOf('pB', 'b', 4)], [PROJECT_A, PROJECT_B]);
			const main = await running(h);
			const d = h.openDialog();
			await settle();
			d.project.change('pB');
			await settle();
			d.task.change('b2');
			await settle();

			d.dialog.applyChanges();
			h.formService.setState(h.timeTrackerQuery.ignition.data); // TimeTrackerComponent, on RESTARTING
			await settle();
			d.close();
			await settle();

			expect(h.formService.getState()).toMatchObject({ projectId: 'pB', taskId: 'b2' });
			expect(await firstValueFrom(main.project.selectedId$)).toBe('pB');
			expect(await firstValueFrom(main.task.selectedId$)).toBe('b2');
			expect(h.taskService.selected).toMatchObject({ id: 'b2', projectId: 'pB' });
			expect(projectIdsListed(h)).toEqual(['pB']);
		});

		it('a pair of two projects never leaves the dialog, whatever the form holds', async () => {
			const h = build([...tasksOf('pA', 'a', 4), ...tasksOf('pB', 'b', 4)], [PROJECT_A, PROJECT_B]);
			await running(h);
			const d = h.openDialog();
			await settle();
			// as if something had put the old task back in the form
			d.dialog.form.patchValue({ projectId: 'pB', taskId: 'a1' }, { emitEvent: false });

			d.dialog.applyChanges();

			// the task of the other project is taken out of the form, and without a task nothing is sent
			expect(d.dialog.form.value).toMatchObject({ projectId: 'pB', taskId: null });
			expect(h.timeTrackerQuery.ignition.state).toBe(IgnitionState.STARTED);
		});
	});

	describe('change dialog cancelled', () => {
		it('Cancel after looking at project B gives the main window back the list of its own project', async () => {
			const h = build([...tasksOf('pA', 'a', 4), ...tasksOf('pB', 'b', 4)], [PROJECT_A, PROJECT_B]);
			await running(h);
			const d = h.openDialog();
			await settle();
			d.project.change('pB');
			await settle();
			expect(projectIdsListed(h)).toEqual(['pB']);

			d.dialog.dismiss(); // Cancel
			d.close();
			await settle();

			expect(h.dialogRef.close).toHaveBeenCalledWith(undefined);
			expect(h.formService.getState()).toMatchObject({ projectId: 'pA', taskId: 'a1' });
			expect(projectIdsListed(h)).toEqual(['pA']);
		});
	});

	describe('the Project field keeps a project that is not on the pages loaded', () => {
		const manyProjects = [
			...Array.from({ length: 30 }, (_, i) => ({ id: `new${i}`, name: `2xx_NEW_${i}` })),
			{ id: 'old', name: '174_PLATEROWKA' }
		];

		it('a project found by search survives the next refresh (timer_tracker_show -> setState)', async () => {
			const h = build(tasksOf('old', 't', 3), manyProjects);
			const project = h.projectSelector();
			await h.projectService.load();
			await h.projectService.search('174');
			project.change('old');
			expect(h.projectService.selectedId).toBe('old');
			// the panel closes: the search ends and the list is back to its first page (10 newest)
			await h.projectService.search(null);
			await settle();
			expect(h.projectQuery.data.some((entry) => entry.id === 'old')).toBe(false);

			// Start -> refreshTimer() -> 'timer_tracker_show' -> setState(saved selection of this computer)
			h.formService.setState({ projectId: 'old' });

			expect(h.projectService.selected).toMatchObject({ id: 'old', name: '174_PLATEROWKA' });
			// and the field can show it: the entry is offered although its page is not loaded
			expect((await firstValueFrom(project.items$)).some((entry) => entry.id === 'old')).toBe(true);
			expect(await firstValueFrom(project.selectedId$)).toBe('old');
		});

		it('a project known only by its id (a new launch, a timer mirrored from the server) is read from the server', async () => {
			const h = build(tasksOf('old', 't', 3), manyProjects);
			h.projectSelector();
			await h.projectService.load();

			h.formService.setState({ projectId: 'old', taskId: 't2' });

			// at once: the ids a start would send
			expect(h.formService.getState()).toMatchObject({ projectId: 'old', taskId: 't2' });
			await settle();
			expect(h.projectService.selected).toMatchObject({ id: 'old', name: '174_PLATEROWKA' });
			expect(h.taskService.selected).toMatchObject({ id: 't2', projectId: 'old' });
		});

		it('an id the server no longer offers (deleted, taken away) is dropped', async () => {
			const h = build([], manyProjects);
			await h.projectService.load();

			h.formService.setState({ projectId: 'gone' });
			await settle();

			expect(h.projectService.selectedId).toBeNull();
		});

		it('an id that cannot be read (network) stays selected', async () => {
			const h = build([], manyProjects);
			await h.projectService.load();
			h.timeTracker.getPaginatedProjects.mockRejectedValueOnce(new Error('timeout'));

			h.formService.setState({ projectId: 'old' });
			await settle();

			expect(h.projectService.selectedId).toBe('old');
			// its page arriving later completes it
			await h.projectService.search('174');
			expect(h.projectService.selected).toMatchObject({ id: 'old', name: '174_PLATEROWKA' });
		});

		it('a selection kept only by its id (the lookup failed last time) is read when the same id is set again', async () => {
			const h = build(tasksOf('old', 't', 3), manyProjects);
			await h.projectService.load();
			h.projectStore.update({ selected: { id: 'old' } as any }); // as restored from the disk

			h.formService.setState({ projectId: 'old' });
			await settle();

			expect(h.projectService.selected).toMatchObject({ id: 'old', name: '174_PLATEROWKA' });
		});

		it('in the dialog: Apply restarts WITH the project just found by search', async () => {
			const h = build([...tasksOf('new0', 'n', 3), ...tasksOf('old', 't', 3)], manyProjects);
			const project = h.projectSelector();
			h.taskSelector();
			await h.projectService.load();
			project.change('new0');
			await settle();
			h.timeTrackerStore.update({ isEditing: true, ignition: { state: IgnitionState.STARTED } });
			const d = h.openDialog();
			await settle();
			// search in the dialog, pick, panel closes (search reset)
			await h.projectService.search('174');
			d.project.change('old');
			await settle();
			d.task.change('t1');
			await h.projectService.search(null);
			await settle();
			// the dialog still shows what was picked
			expect(await firstValueFrom(d.project.selectedId$)).toBe('old');
			expect((await firstValueFrom(d.project.items$)).some((entry) => entry.id === 'old')).toBe(true);

			d.dialog.applyChanges();
			h.formService.setState(h.timeTrackerQuery.ignition.data);

			// silentRestart() reads these
			expect(h.projectService.selectedId).toBe('old');
			expect(h.taskService.selectedId).toBe('t1');
			await settle();
			expect(h.projectService.selected).toMatchObject({ name: '174_PLATEROWKA' });
		});

		it('setState() keeps the team: it is set before the project, whose selection empties the team list', async () => {
			const h = build(tasksOf('pA', 'a', 3), [PROJECT_A, PROJECT_B], [{ id: 'team-1' }]);
			h.projectSelector();
			await h.projectService.load();
			await h.teamService.load();

			h.formService.setState({ clientId: '', projectId: 'pB', teamId: 'team-1', taskId: '', note: '' });

			expect(h.projectService.selectedId).toBe('pB');
			expect(h.teamService.selectedId).toBe('team-1');
		});
	});

	describe('only open tasks: the pages a load pulls in (task-selector.service.ts load)', () => {
		it('during a search the next pages are asked WITH the search term', async () => {
			// 12 tasks match "match" (one of the first ten is done), 12 do not
			const matching = tasksOf('pA', 'm', 12, [2]).map((task) => ({ ...task, title: `match ${task.id}` }));
			const other = tasksOf('pA', 'x', 12).map((task) => ({ ...task, title: `other ${task.id}` }));
			const h = build([...other, ...matching], [PROJECT_A]);
			const project = h.projectSelector();
			h.taskSelector();
			await h.projectService.load();
			project.change('pA');
			await settle();
			h.timeTracker.getPaginatedTasks.mockClear();

			await h.taskService.search('match'); // what the selector does once the user typed "match"
			await settle();

			expect(asked(h)).toEqual(['pA:1:match', 'pA:2:match']);
			expect(h.taskQuery.data.some((task: any) => task.title.startsWith('other'))).toBe(false);
			expect(h.taskQuery.data).toHaveLength(11);

			// the search over: the list is the project's again
			await h.taskService.search(null);
			expect(h.taskService.searchTerm).toBeNull();
			expect(h.taskQuery.data.some((task: any) => task.title.startsWith('other'))).toBe(true);
		});

		it('the pages are pulled in by the load itself, also when no selector is shown (expanded view)', async () => {
			const h = build(tasksOf('pA', 'a', 25, [1, 2, 3]), [PROJECT_A]);
			await h.taskService.load({ projectId: 'pA' });
			await settle();

			// page 1 lost three tasks, so page 2 follows; page 2 lost none, the list waits for a scroll
			expect(h.timeTracker.getPaginatedTasks).toHaveBeenCalledTimes(2);
			expect(h.taskQuery.page).toBe(2);
			expect(h.taskQuery.data).toHaveLength(17);
		});

		it('a project with a few open tasks among many closed ones lists all the open ones at once', async () => {
			// as project 185 at GARD: 108 tasks, 4 open
			const open = [7, 41, 77, 103];
			const closed = Array.from({ length: 108 }, (_, i) => i + 1).filter((n) => !open.includes(n));
			const h = build(tasksOf('pA', 'a', 108, closed), [PROJECT_A]);
			const project = h.projectSelector();
			h.taskSelector();
			await h.projectService.load();
			await settle();
			h.timeTracker.getPaginatedTasks.mockClear();

			project.change('pA');
			await settle();

			expect(h.taskQuery.data.map((task) => task.id)).toEqual(['a7', 'a41', 'a77', 'a103']);
			expect(h.timeTracker.getPaginatedTasks).toHaveBeenCalledTimes(11);
		});

		it('two selectors showing the list (main window and dialog) do not skip or mix pages', async () => {
			const h = build(tasksOf('pA', 'a', 45, [2, 13]), [PROJECT_A]);
			const project = h.projectSelector();
			h.taskSelector();
			h.taskSelector(); // a second subscriber to the page
			await h.projectService.load();
			project.change('pA');
			await settle();

			expect(h.taskQuery.data.map((task) => task.id)).toEqual(
				tasksOf('pA', 'a', 30)
					.map((task) => task.id)
					.filter((id) => !['a2', 'a13'].includes(id))
			);
		});
	});

	describe('task table (the "Tasks" tab)', () => {
		it('a row that is not on the selector pages loaded so far can be selected', async () => {
			const h = build(tasksOf('pA', 'a', 25), [PROJECT_A]);
			await h.taskService.load({ projectId: 'pA' }); // page 1: a1..a10
			h.taskService.selected = 'a3';
			expect(h.taskService.selectedId).toBe('a3');

			// TaskTableComponent.handleSelectedTaskChange(row): a row of the table's own page 2
			h.taskService.selected = { id: 'a17', title: 'a-task-17', projectId: 'pA' } as any;

			expect(h.taskService.selectedId).toBe('a17');
		});
	});

	describe('offline', () => {
		it('typing a search while offline leaves the list as it is', async () => {
			jest.useFakeTimers();
			try {
				const h = build(tasksOf('pA', 'a', 5), [PROJECT_A]);
				const task = h.taskSelector();
				await h.taskService.load({ projectId: 'pA' });
				expect(h.taskQuery.data).toHaveLength(5);

				(h.store as any).isOffline = true;
				task.search$.next('a');
				await jest.advanceTimersByTimeAsync(400);

				expect(h.taskQuery.data).toHaveLength(5);
			} finally {
				jest.useRealTimers();
			}
		});
	});

	// Audit 14.12 (was: 11 requests for pages on every reload of the list; an empty list with open tasks left).
	describe('the real page of the task list: 50 tasks (TASK_PAGE_SIZE)', () => {
		const real = (tasks: FakeTask[]) => build(tasks, [PROJECT_A], [], TASK_PAGE_SIZE);

		it('a project with 108 tasks, 4 of them open: 3 requests for pages, all 4 listed', async () => {
			const closed = Array.from({ length: 104 }, (_, i) => i + 1); // the open ones last: the worst case
			const h = real(tasksOf('pA', 'a', 108, closed));
			h.projectStore.update({ selected: PROJECT_A as any });

			await h.taskService.load();
			await settle();

			expect(h.taskQuery.data).toHaveLength(4);
			expect(h.timeTracker.getPaginatedTasks).toHaveBeenCalledTimes(3);
			expect(h.timeTracker.getTasksStatistics).toHaveBeenCalledTimes(1);
		});

		it('520 closed tasks before the only open one: it is found, the list is not empty', async () => {
			const closed = Array.from({ length: 520 }, (_, i) => i + 1);
			const h = real(tasksOf('pA', 'a', 521, closed));
			h.projectStore.update({ selected: PROJECT_A as any });

			await h.taskService.load();
			await settle();

			expect(h.taskQuery.data.map((task) => task.id)).toEqual(['a521']);
			expect(h.timeTracker.getPaginatedTasks).toHaveBeenCalledTimes(11);
		});

		it('without a project, 1000 tasks with the 5 open ones last: all found in one load', async () => {
			const closed = Array.from({ length: 995 }, (_, i) => i + 1);
			const h = real(tasksOf('pA', 'a', 1000, closed));

			await h.taskService.load();
			await settle();

			expect(h.taskQuery.data).toHaveLength(5);
			expect(h.timeTracker.getPaginatedTasks).toHaveBeenCalledTimes(20);
		});

		it('a list of open tasks takes one request for a page of 50', async () => {
			const h = real(tasksOf('pA', 'a', 60));
			h.projectStore.update({ selected: PROJECT_A as any });

			await h.taskService.load();
			await settle();

			expect(h.taskQuery.data).toHaveLength(50);
			expect(h.timeTracker.getPaginatedTasks).toHaveBeenCalledTimes(1);
		});

		it('the list comes also when the time worked on the tasks cannot be read', async () => {
			const h = real(tasksOf('pA', 'a', 5));
			h.timeTracker.getTasksStatistics.mockRejectedValueOnce(new Error('timeout'));
			jest.spyOn(console, 'warn').mockImplementation(() => undefined);

			await h.taskService.load();
			await settle();

			expect(h.taskQuery.data).toHaveLength(5);
			jest.restoreAllMocks();
		});
	});

	// Audit 14.12: "Apply" with only the note changed took the task off the time log.
	describe('change dialog: a running task known only by its id', () => {
		const idOnly = async (h: ReturnType<typeof build>) => {
			h.store.selectedOrganization = { requireTask: false } as any;
			h.projectStore.update({ selected: PROJECT_A as any });
			// (the lookup is pending or failed, e.g. after a network error)
			h.taskStore.update({ selected: { id: 'x9' } as any, data: [] });
			h.timeTrackerStore.update({ isEditing: true, ignition: { state: IgnitionState.STARTED } });
			const d = h.openDialog();
			await settle();
			return d;
		};

		it('stays when only the note is changed', async () => {
			const h = build(tasksOf('pA', 'a', 4), [PROJECT_A]);
			const { dialog } = await idOnly(h);
			expect(dialog.form.get('taskId').value).toBe('x9');

			dialog.form.get('note').setValue('nowa notatka');
			dialog.applyChanges();

			expect(h.timeTrackerQuery.ignition.state).toBe(IgnitionState.RESTARTING);
			expect(h.timeTrackerQuery.ignition.data.taskId).toBe('x9');
			expect(h.timeTrackerQuery.ignition.data.projectId).toBe('pA');
		});

		it('goes when another project is chosen', async () => {
			const h = build([...tasksOf('pA', 'a', 4), ...tasksOf('pB', 'b', 4)], [PROJECT_A, PROJECT_B]);
			const d = await idOnly(h);

			d.project.change('pB');
			await settle();

			expect(d.dialog.form.get('taskId').value).toBeNull();
		});
	});
});

describe('GARD: "Add task" while the timer runs (the employee adds their task "Przerwa")', () => {
	/** The server that creates the task and lists it from then on. */
	function withTaskCreation(h: ReturnType<typeof build>, tasks: FakeTask[]) {
		const saveNewTask = jest.fn(async (_data: any, payload: any) => {
			const task = { id: 'new-1', title: payload.title, projectId: payload.projectId ?? null, status: 'open' };
			tasks.push(task as FakeTask);
			return task;
		});
		(h.timeTracker as any).saveNewTask = saveNewTask;
		(h.store as any).user = { employee: { id: 'emp-1' } };
		return saveNewTask;
	}

	it('in the change dialog, under the running project: the task is created in that project and can be applied', async () => {
		const tasks = tasksOf('pA', 'a', 3);
		const h = build(tasks, [PROJECT_A, PROJECT_B]);
		const saveNewTask = withTaskCreation(h, tasks);
		await running(h);
		const d = h.openDialog();
		await settle();

		await d.task.addNewTask('Przerwa');
		await settle();
		expect(saveNewTask.mock.calls[0][1]).toMatchObject({ title: 'Przerwa', projectId: 'pA' });
		expect(h.taskQuery.data.map((task: any) => task.id)).toContain('new-1');

		d.task.change('new-1');
		await settle();
		d.dialog.applyChanges();
		expect(h.timeTrackerStore.getValue().ignition).toMatchObject({
			state: IgnitionState.RESTARTING,
			data: { projectId: 'pA', taskId: 'new-1' }
		});
	});

	it('in the change dialog, after another project was chosen there: the task is created in THAT project, not in the running one', async () => {
		const tasks = [...tasksOf('pA', 'a', 3), ...tasksOf('pB', 'b', 3)];
		const h = build(tasks, [PROJECT_A, PROJECT_B]);
		const saveNewTask = withTaskCreation(h, tasks);
		await running(h);
		const d = h.openDialog();
		await settle();
		d.project.change('pB');
		await settle();

		await d.task.addNewTask('Przerwa');
		await settle();
		expect(saveNewTask.mock.calls[0][1]).toMatchObject({ title: 'Przerwa', projectId: 'pB' });

		d.task.change('new-1');
		await settle();
		d.dialog.applyChanges();
		// project and task of one project: the pair is sent as chosen, the task is not taken out again
		expect(h.timeTrackerStore.getValue().ignition).toMatchObject({
			state: IgnitionState.RESTARTING,
			data: { projectId: 'pB', taskId: 'new-1' }
		});
	});

	it('in the main window (timer stopped): the task is created in the project selected there, as before', async () => {
		const tasks = tasksOf('pA', 'a', 3);
		const h = build(tasks, [PROJECT_A, PROJECT_B]);
		const saveNewTask = withTaskCreation(h, tasks);
		const project = h.projectSelector();
		const task = h.taskSelector();
		await h.projectService.load();
		project.change('pA');
		await settle();

		await task.addNewTask('Przerwa');
		expect(saveNewTask.mock.calls[0][1]).toMatchObject({ title: 'Przerwa', projectId: 'pA' });
	});
});
