import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { ProjectColumnViewComponent } from './project-column-view.component';

describe('ProjectColumnViewComponent', () => {
	it('says so when there is no project', async () => {
		await TestBed.configureTestingModule({
			imports: [ProjectColumnViewComponent],
			providers: [provideTranslateService()]
		}).compileComponents();
		const fixture = TestBed.createComponent(ProjectColumnViewComponent);
		fixture.detectChanges();
		expect(fixture.nativeElement.textContent).toContain('REPORT_PAGE.NO_PROJECT');
	});
});
