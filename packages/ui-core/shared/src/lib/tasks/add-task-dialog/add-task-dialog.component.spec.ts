import { ComponentFixture, TestBed } from '@angular/core/testing';
import { By } from '@angular/platform-browser';
import { of, Subject } from 'rxjs';
import {
	IOrganization,
	IOrganizationProject,
	IOrganizationProjectModule,
	IOrganizationSprint,
	IPagination,
	ITask,
	IUser,
	TaskStatusEnum,
	TaskTypeEnum
} from '@gauzy/contracts';
import { AddTaskDialogComponent } from './add-task-dialog.component';
import { AddTaskDialogModule } from './add-task-dialog.module';
import {
	AuthService,
	EmployeesService,
	OrganizationProjectModuleService,
	SprintService,
	Store
} from '@gauzy/ui-core/core';
import { ProjectSelectorComponent } from '../../selectors/project/project/project.component';
import { ContactSelectorComponent } from '../../contact-selector/contact-selector.component';
describe('AddTaskDialogComponent', () => {
	let component: AddTaskDialogComponent;
	let fixture: ComponentFixture<AddTaskDialogComponent>;
	beforeEach(async () => {
		await TestBed.configureTestingModule({
			// Not standalone: import its NgModule. EmployeesService and AuthService are provided by the host feature
			// modules in the app.
			imports: [AddTaskDialogModule],
			providers: [EmployeesService, AuthService],
			teardown: { destroyAfterEach: false }
		}).compileComponents();
	});
	beforeEach(() => {
		fixture = TestBed.createComponent(AddTaskDialogComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});
	it('should create', () => {
		expect(component).toBeTruthy();
	});

	it('leaves the parent to the user, and heads a new task as one', () => {
		expect(component.form.get('parentId').enabled).toBe(true);
		expect(component.headingKey).toBe('TASKS_PAGE.CREATE_TASK');
	});

	describe('a parent fixed by the opener', () => {
		const PARENT = { id: 'parent-1', title: 'The parent' } as ITask;
		let store: Store;

		beforeEach(async () => {
			// The form takes the task once the organization is known.
			store = TestBed.inject(Store);
			store.user = { id: 'user-1', tenantId: 'tenant-1' } as IUser;
			store.selectedOrganization = { id: 'organization-1', tenantId: 'tenant-1' } as IOrganization;
			fixture = TestBed.createComponent(AddTaskDialogComponent);
			component = fixture.componentInstance;
			component.selectedTask = { parent: PARENT, status: TaskStatusEnum.OPEN } as ITask;
			component.parentLocked = true;
			fixture.detectChanges();
			await fixture.whenStable();
		});

		afterEach(() => {
			store.selectedOrganization = null;
		});

		it('shows the field but does not let it change', () => {
			expect(component.form.get('parentId').disabled).toBe(true);
		});

		it('heads the dialog as adding a subtask', () => {
			expect(component.headingKey).toBe('TASK_VIEW.ADD_SUBTASK');
		});

		it('leaves the parent out of what it answers: the opener sets it', () => {
			component.form.get('title').setValue('A subtask');

			expect(component.form.getRawValue().parentId).toBe(PARENT.id);
			expect(component.form.value).not.toHaveProperty('parentId');
		});

		it('still heads a task being edited as an edit', () => {
			component.selectedTask = { id: 'task-1', parent: PARENT } as ITask;

			expect(component.headingKey).toBe('TASKS_PAGE.EDIT_TASK');
		});
	});

	describe('optional client', () => {
		const ACME = 'client-acme';
		const GLOBEX = 'client-globex';

		const projectSelector = (): ProjectSelectorComponent =>
			fixture.debugElement.query(By.directive(ProjectSelectorComponent)).componentInstance;

		/** A project of the other client, as the project selector would report it. */
		const intranet = { id: 'project-2', name: 'Intranet', organizationContactId: GLOBEX } as IOrganizationProject;

		const selectProject = (organizationContactId: string | null) => {
			component.form.patchValue({
				project: { id: 'project-1', name: 'Website', organizationContactId },
				projectId: 'project-1'
			});
		};

		it('offers a client selector, empty by default', () => {
			expect(fixture.debugElement.query(By.directive(ContactSelectorComponent))).toBeTruthy();
			expect(component.organizationContactControl.value).toBeNull();
		});

		it('leaves the project list unfiltered while no client is picked', () => {
			expect(projectSelector().organizationContactId).toBeFalsy();
		});

		it('narrows the project list to the picked client', () => {
			component.organizationContactControl.setValue(ACME);
			fixture.detectChanges();

			expect(projectSelector().organizationContactId).toBe(ACME);
		});

		it('clears a selected project that belongs to another client', () => {
			selectProject(GLOBEX);

			component.organizationContactControl.setValue(ACME);

			expect(component.form.get('projectId').value).toBeNull();
			expect(component.form.get('project').value).toBeNull();
		});

		it("offers none of the previous list's projects while the picked client's list loads", () => {
			projectSelector().projects = [intranet];

			component.organizationContactControl.setValue(ACME);
			fixture.detectChanges();

			expect(projectSelector().projects).toEqual([]);
		});

		it('does not keep a project of another client picked in the project selector', () => {
			component.organizationContactControl.setValue(ACME);
			fixture.detectChanges();

			projectSelector().selectProject(intranet);

			expect(component.form.get('projectId').value).toBeNull();
			expect(component.form.get('project').value).toBeNull();
		});

		it('keeps a project of the picked client picked in the project selector', () => {
			const website = { id: 'project-1', name: 'Website', organizationContactId: ACME } as IOrganizationProject;
			component.organizationContactControl.setValue(ACME);
			fixture.detectChanges();

			projectSelector().selectProject(website);

			expect(component.form.get('projectId').value).toBe('project-1');
			expect(component.form.get('project').value).toEqual(website);
		});

		it("clears that project's modules with it, so none are saved on a task without a project", () => {
			selectProject(GLOBEX);
			component.availableModules = [{ id: 'module-1', name: 'Checkout' } as IOrganizationProjectModule];
			component.onModulesSelected(['module-1']);
			component.form.patchValue({ modules: ['module-1'] });

			component.organizationContactControl.setValue(ACME);

			expect(component.selectedModules).toEqual([]);
			expect(component.availableModules).toEqual([]);
			expect(component.form.get('modules').value).toEqual([]);
		});

		it('ignores modules that arrive for a project the client cleared meanwhile', async () => {
			const answer = new Subject<IPagination<IOrganizationProjectModule>>();
			jest.spyOn(TestBed.inject(OrganizationProjectModuleService), 'getAllModulesByProjectId').mockReturnValue(
				answer
			);
			component.organization = { id: 'organization-1' } as IOrganization;
			selectProject(GLOBEX); // asks for the project's modules

			component.organizationContactControl.setValue(ACME); // clears the project before they arrive
			answer.next({ items: [{ id: 'module-1', name: 'Checkout' } as IOrganizationProjectModule], total: 1 });
			await fixture.whenStable();

			expect(component.availableModules).toEqual([]);
		});

		it('names the client field with its label, for screen readers', () => {
			const input: HTMLInputElement = fixture.nativeElement.querySelector('ga-contact-selector input');

			expect(input.id).toBe('add-task-client');
			expect(fixture.nativeElement.querySelector('label[for="add-task-client"]')).toBeTruthy();
		});

		it('keeps a selected project of the picked client', () => {
			selectProject(ACME);
			component.onModulesSelected(['module-1']);

			component.organizationContactControl.setValue(ACME);

			expect(component.form.get('projectId').value).toBe('project-1');
			expect(component.selectedModules).toEqual(['module-1']);
		});

		it('keeps the selected project when the client is cleared again', () => {
			selectProject(ACME);
			component.organizationContactControl.setValue(ACME);
			fixture.detectChanges();
			expect(projectSelector().organizationContactId).toBe(ACME);

			component.organizationContactControl.setValue(null);
			fixture.detectChanges();

			expect(component.form.get('projectId').value).toBe('project-1');
			expect(projectSelector().organizationContactId).toBeFalsy();
		});

		it('never sends the client with the task', () => {
			component.organizationContactControl.setValue(ACME);

			expect(component.form.value).not.toHaveProperty('organizationContactId');
			expect(component.form.value).not.toHaveProperty('organizationContact');
		});
	});

	/*
	 * The modules a project offers load when the dialog's project changes. They used to load only because the
	 * project selector re-applied the URL's project after its first list; it no longer does that over a project
	 * the form already has, so the dialog must load them for its own starting project.
	 */
	describe("the starting project's modules", () => {
		const checkout = { id: 'module-1', name: 'Checkout' } as IOrganizationProjectModule;
		const website = { id: 'project-1', name: 'Website' } as IOrganizationProject;
		let store: Store;

		beforeEach(() => {
			jest.spyOn(TestBed.inject(OrganizationProjectModuleService), 'getAllModulesByProjectId').mockReturnValue(
				of({ items: [checkout], total: 1 })
			);
			store = TestBed.inject(Store);
			store.user = { id: 'user-1', tenantId: 'tenant-1' } as IUser;
			store.selectedOrganization = { id: 'organization-1', tenantId: 'tenant-1' } as IOrganization;
		});

		afterEach(() => {
			store.selectedProject = null;
			store.selectedOrganization = null;
		});

		const open = async (task?: ITask) => {
			const dialog = TestBed.createComponent(AddTaskDialogComponent);
			dialog.componentInstance.task = task;
			dialog.detectChanges();
			await dialog.whenStable();
			return dialog.componentInstance;
		};

		it('keeps the modules of a task saved unchanged', async () => {
			const dialog = await open({
				id: 'task-1',
				title: 'Checkout flow',
				status: TaskStatusEnum.OPEN,
				project: website,
				modules: [checkout],
				members: [],
				teams: []
			} as ITask);

			expect(dialog.availableModules).toEqual([checkout]);

			dialog.onSave();

			expect(dialog.form.get('modules').value).toEqual([checkout]);
		});

		it("offers the page's selected project's modules to a new task", async () => {
			store.selectedProject = website;

			const dialog = await open();

			expect(dialog.form.get('projectId').value).toBe('project-1');
			expect(dialog.availableModules).toEqual([checkout]);
		});
	});

	/*
	 * Fields Hubstaff Tasks users have in the task itself: start date, kind of task and sprint.
	 */
	describe('start date, type and sprint', () => {
		const website = { id: 'project-1', name: 'Website' } as IOrganizationProject;
		const sprint50 = { id: 'sprint-50', name: 'Sprint 50', projectId: 'project-1' } as IOrganizationSprint;
		const sprint49 = { id: 'sprint-49', name: 'Sprint 49', projectId: 'project-1' } as IOrganizationSprint;
		let store: Store;
		let getProjectSprints: jest.SpyInstance;

		beforeEach(() => {
			jest.spyOn(TestBed.inject(OrganizationProjectModuleService), 'getAllModulesByProjectId').mockReturnValue(
				of({ items: [], total: 0 })
			);
			getProjectSprints = jest
				.spyOn(TestBed.inject(SprintService), 'getProjectSprints')
				.mockResolvedValue([sprint50, sprint49]);
			store = TestBed.inject(Store);
			store.user = { id: 'user-1', tenantId: 'tenant-1' } as IUser;
			store.selectedOrganization = { id: 'organization-1', tenantId: 'tenant-1' } as IOrganization;
		});

		afterEach(() => {
			store.selectedProject = null;
			store.selectedOrganization = null;
		});

		const open = async (task?: ITask) => {
			const dialog = TestBed.createComponent(AddTaskDialogComponent);
			dialog.componentInstance.task = task;
			dialog.detectChanges();
			await dialog.whenStable();
			return dialog.componentInstance;
		};

		it('makes a new task a plain task, with no dates and no sprint', async () => {
			const dialog = await open();

			expect(dialog.form.get('issueType').value).toBe(TaskTypeEnum.TASK);
			expect(dialog.form.get('startDate').value).toBeFalsy();
			expect(dialog.form.get('organizationSprintId').value).toBeNull();
		});

		it("offers the project's sprints", async () => {
			store.selectedProject = website;

			const dialog = await open();

			expect(getProjectSprints).toHaveBeenCalledWith(expect.objectContaining({ projectId: 'project-1' }));
			expect(dialog.availableSprints).toEqual([sprint50, sprint49]);
		});

		it('shows what an edited task has and sends it back', async () => {
			const dialog = await open({
				id: 'task-1',
				title: 'Checkout flow',
				status: TaskStatusEnum.OPEN,
				project: website,
				issueType: TaskTypeEnum.BUG,
				startDate: new Date('2026-12-01'),
				organizationSprintId: 'sprint-50',
				members: [],
				teams: []
			} as ITask);

			expect(dialog.form.get('issueType').value).toBe(TaskTypeEnum.BUG);
			expect(dialog.form.get('startDate').value).toEqual(new Date('2026-12-01'));
			expect(dialog.form.get('organizationSprintId').value).toBe('sprint-50');
			expect(dialog.form.value).toEqual(
				expect.objectContaining({ issueType: TaskTypeEnum.BUG, organizationSprintId: 'sprint-50' })
			);
		});

		it("drops a sprint that is not the project's", async () => {
			getProjectSprints.mockResolvedValue([sprint49]);

			const dialog = await open({
				id: 'task-1',
				title: 'Checkout flow',
				status: TaskStatusEnum.OPEN,
				project: website,
				organizationSprintId: 'sprint-of-another-project',
				members: [],
				teams: []
			} as ITask);

			expect(dialog.form.get('organizationSprintId').value).toBeNull();
		});

		it('clears the sprint with the project', async () => {
			store.selectedProject = website;
			const dialog = await open();
			dialog.form.patchValue({ organizationSprintId: 'sprint-50' });

			dialog.organizationContactControl.setValue('another-client');

			expect(dialog.form.get('organizationSprintId').value).toBeNull();
			expect(dialog.availableSprints).toEqual([]);
		});

		it('offers no sprint when the sprints cannot be read', async () => {
			getProjectSprints.mockRejectedValue(new Error('403'));
			store.selectedProject = website;

			const dialog = await open();

			expect(dialog.availableSprints).toEqual([]);
		});
	});
});
