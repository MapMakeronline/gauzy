import { TestBed } from '@angular/core/testing';
import { provideTranslateService } from '@ngx-translate/core';
import { of } from 'rxjs';
import { AutoRefreshService } from '../../../+state/auto-refresh/auto-refresh.service';
import { RecapQuery } from '../../../+state/recap.query';
import { RecapService } from '../../../+state/recap.service';
import { RequestQuery } from '../../../+state/request/request.query';
import { ActivityReportComponent } from './activity-report.component';

describe('ActivityReportComponent', () => {
	it('shows the day, the project and the time of the activities, also without a project', async () => {
		const activity = [{ title: 'Editor', duration: 3725, duration_percentage: 40 }];
		const dailyActivities = [
			{
				date: '2026-12-28',
				employees: [{ projects: [{ project: { name: 'Project A' }, activity }, { project: null, activity }] }]
			}
		];
		await TestBed.configureTestingModule({
			imports: [ActivityReportComponent],
			providers: [
				provideTranslateService(),
				{ provide: RecapQuery, useValue: { range$: of({}), state$: of({ dailyActivities }) } },
				{ provide: RequestQuery, useValue: { request$: of({}) } },
				{ provide: RecapService, useValue: { getDailyReport: () => Promise.resolve() } },
				{ provide: AutoRefreshService, useValue: { refresh$: of(true) } }
			]
		}).compileComponents();
		const fixture = TestBed.createComponent(ActivityReportComponent);
		fixture.detectChanges();
		const text = fixture.nativeElement.textContent;
		expect(text).toContain('December 28, 2026');
		expect(text).toContain('Project A');
		expect(text).toContain('REPORT_PAGE.NO_PROJECT');
		expect(text).toContain('01:02:05');
	});
});
