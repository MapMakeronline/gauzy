import { ComponentFixture, TestBed } from '@angular/core/testing';
import { TaskTableComponent } from './task-table.component';
import { IUser } from '@gauzy/contracts';
import { Store } from '../../../services';
import { By } from '@angular/platform-browser';
import { Angular2SmartTableComponent } from 'angular2-smart-table';
import { SearchTermStore } from '../search/+state/search-term.store';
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
});
