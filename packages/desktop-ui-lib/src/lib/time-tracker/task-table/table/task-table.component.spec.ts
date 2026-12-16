import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TaskTableComponent } from './task-table.component';
import { IUser } from '@gauzy/contracts';
import { Store, ToastrNotificationService } from '../../../services';
import { By } from '@angular/platform-browser';
import { Angular2SmartTableComponent } from 'angular2-smart-table';
import { SearchTermStore } from '../search/+state/search-term.store';
import { ActionButtonComponent } from '../action-button/action-button.component';
import { IgnitionState, TimeTrackerStore } from '../../+state/time-tracker.store';
import { ProjectSelectorService } from '../../../shared/features/project-selector/+state/project-selector.service';
import { TaskSelectorService } from '../../../shared/features/task-selector/+state/task-selector.service';
import { TeamSelectorService } from '../../../shared/features/team-selector/+state/team-selector.service';
import { SelectorElectronService } from '../../../shared/services/selector-electron.service';
import { ElectronService } from '../../../electron/services';
describe('TaskTableComponent', () => {
	let component: TaskTableComponent;
	let fixture: ComponentFixture<TaskTableComponent>;
	beforeEach(async () => {
		await TestBed.configureTestingModule({
			imports: [TaskTableComponent]
		}).compileComponents();
		// The task table only builds its data source for a signed-in employee in an organization, which the
		// time tracker always has; a bare store has none, and `loading$` was read from a missing source.
		const store = TestBed.inject(Store);
		store.tenantId = 'tenant-1';
		store.organizationId = 'organization-1';
		store.user = { id: 'user-1', employee: { id: 'employee-1' } } as IUser;
		fixture = TestBed.createComponent(TaskTableComponent);
		component = fixture.componentInstance;
		fixture.detectChanges();
	});
	it('should create', () => {
		expect(component).toBeTruthy();
	});

	// GARD: the table went on showing the tasks of the project (or search) chosen before, until the next click in
	// it: this component is checked on push, and nothing marked it when the rows of a new source arrived.
	it('is checked again when the rows of a new source arrive', () => {
		const first = component.smartTableSource;
		TestBed.inject(SearchTermStore).update({ value: 'Timer B' });
		const source = component.smartTableSource;
		expect(source).not.toBe(first);
		const markForCheck = jest.spyOn((component as any).changeDetector, 'markForCheck');

		(source as any).onChangedSource.next({ action: 'refresh', elements: [] });

		expect(markForCheck).toHaveBeenCalled();
		fixture.detectChanges();
		const table = fixture.debugElement.query(By.directive(Angular2SmartTableComponent)).componentInstance;
		expect(table.source).toBe(source);
	});

	// GARD: a task saved in the "Add task" dialog was not in the table 40 seconds later, only after the program was
	// started again: the table reads its rows when the project, the team or the search changes, and a new task
	// changes none of them (`refresh-timer`, sent after the dialog, reloads the timer's fields, not the table).
	describe('a task added with the "Add task" dialog', () => {
		const project = { id: 'project-1', name: '195' } as any;
		const added = { id: 'task-new', title: 'Test Timer D', projectId: 'project-1' } as any;
		let saved: jest.SpyInstance;
		let sent: jest.Mock;

		beforeEach(() => {
			const projects = TestBed.inject(ProjectSelectorService);
			projects.selectorStore.update({ data: [project], selected: project });
			saved = jest.spyOn(TestBed.inject(SelectorElectronService), 'update').mockImplementation(() => undefined);
			jest.spyOn(TestBed.inject(ToastrNotificationService), 'success').mockImplementation(() => undefined);
			sent = jest.fn();
			(TestBed.inject(ElectronService) as any).ipcRenderer = { send: sent, invoke: jest.fn(), on: jest.fn() };
			fixture.detectChanges();
		});

		/** What the dialog hands over when it closes after a save. */
		function closeDialogWith(task: any) {
			const button: ActionButtonComponent = fixture.debugElement.query(
				By.directive(ActionButtonComponent)
			).componentInstance;
			button.onCreateNewTask({ isSuccess: true, message: 'created', task });
			button.onFinishAdding();
		}

		it('the table reads its rows again at once (it used to keep the rows it had)', () => {
			const before = component.smartTableSource;

			closeDialogWith(added);

			expect(component.smartTableSource).not.toBe(before);
			fixture.detectChanges();
			const table = fixture.debugElement.query(By.directive(Angular2SmartTableComponent)).componentInstance;
			expect(table.source).toBe(component.smartTableSource);
		});

		it('with the timer stopped, the task becomes the timer\'s task and is saved as its choice before the refresh', () => {
			const order: string[] = [];
			saved.mockImplementation(() => void order.push('saved'));
			sent.mockImplementation((channel: string) => void order.push(channel));

			closeDialogWith(added);

			const tasks = TestBed.inject(TaskSelectorService);
			expect(tasks.selectedId).toBe('task-new');
			expect(tasks.getAll().map((task) => task.id)).toContain('task-new');
			expect(TestBed.inject(ProjectSelectorService).selectedId).toBe('project-1');
			expect(saved).toHaveBeenCalledWith({ taskId: 'task-new', projectId: 'project-1' });
			expect(order).toEqual(['saved', 'refresh-timer']);
		});

		it('a running timer keeps its task: the new one is listed, and the table still reads its rows again', () => {
			const tasks = TestBed.inject(TaskSelectorService);
			const running = { id: 'task-running', title: 'A', projectId: 'project-1' } as any;
			tasks.selectorStore.update({ data: [running], selected: running });
			TestBed.inject(TimeTrackerStore).ignition({ state: IgnitionState.STARTED });
			const before = component.smartTableSource;

			closeDialogWith(added);

			expect(tasks.selectedId).toBe('task-running');
			expect(tasks.getAll().map((task) => task.id)).toEqual(['task-running', 'task-new']);
			expect(saved).not.toHaveBeenCalled();
			expect(component.smartTableSource).not.toBe(before);
		});

		it('a dialog closed without a task (cancelled) changes nothing in the table', () => {
			const before = component.smartTableSource;
			const button: ActionButtonComponent = fixture.debugElement.query(
				By.directive(ActionButtonComponent)
			).componentInstance;

			button.onFinishAdding();

			expect(component.smartTableSource).toBe(before);
			expect(saved).not.toHaveBeenCalled();
		});
	});

	// GARD 0.2.6: after a switch to another organization the table said "no tasks" until the tab was changed: with
	// no project and no team chosen nothing told it to read its rows for the employee of the new organization.
	it('reads its rows again for the employee of the organization switched to', () => {
		const before = component.smartTableSource;
		const store = TestBed.inject(Store);
		store.organizationId = 'organization-2';

		store.user = { id: 'user-1', employee: { id: 'employee-2' } } as IUser;

		const source: any = component.smartTableSource;
		expect(source).not.toBe(before);
		expect(source.conf.where).toMatchObject({ organizationId: 'organization-2', members: { id: 'employee-2' } });
	});

	// GARD 0.2.6: with a team chosen the table asked for the tasks that are the employee's AND the team's, so a task
	// of the employee in a project, without a team, was missing ("no tasks"). It asks for the two lists now.
	describe('with a team chosen', () => {
		const team = { id: 'team-1', name: 'MapMaker', members: [{ id: 'row-1', employeeId: 'employee-1' }] } as any;

		it('asks for the tasks of the employee (without the team) and for the tasks of the team', () => {
			TestBed.inject(TeamSelectorService).selectorStore.update({ data: [team], selected: team });

			const source: any = component.smartTableSource;
			expect(source.conf.where).toEqual({
				tenantId: 'tenant-1',
				organizationId: 'organization-1',
				members: { id: 'employee-1' }
			});
			expect(source.alsoWhere).toEqual([
				{ tenantId: 'tenant-1', organizationId: 'organization-1', teams: ['team-1'] }
			]);
		});

		it('without a team there is only the list of the employee', () => {
			const source: any = component.smartTableSource;

			expect(source.conf.where).toMatchObject({ members: { id: 'employee-1' } });
			expect(source.conf.where.teams).toBeUndefined();
			expect(source.alsoWhere).toEqual([]);
		});
	});
});
