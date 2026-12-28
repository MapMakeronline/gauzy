import { TestBed } from '@angular/core/testing';
import { StatisticComponent } from './statistic.component';

describe('StatisticComponent', () => {
	it('shows the time of an item', async () => {
		await TestBed.configureTestingModule({ imports: [StatisticComponent] }).compileComponents();
		const fixture = TestBed.createComponent(StatisticComponent);
		fixture.componentInstance.items = [{ title: 'Project A', duration: 3725, durationPercentage: '40' }];
		fixture.detectChanges();
		const text = fixture.nativeElement.textContent;
		expect(text).toContain('Project A');
		expect(text).toContain('1h 2m 5s');
	});
});
