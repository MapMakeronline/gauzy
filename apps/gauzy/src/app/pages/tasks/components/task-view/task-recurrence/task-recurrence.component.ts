import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, type SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { NbButtonModule, NbIconModule, NbInputModule, NbSpinnerModule } from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import * as moment from 'moment-timezone';
import { ID, IOrganization, ITaskRecurrence, TaskRecurrenceFrequencyEnum } from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { ToastrService } from '@gauzy/ui-core/core';

/** The form's frequency: none, or one of the rule's. */
export type RecurrenceChoice = 'none' | TaskRecurrenceFrequencyEnum;

/** The rule as the form edits it. */
export interface IRecurrenceForm {
	frequency: RecurrenceChoice;
	interval: number;
	weekday: number | null;
	monthDay: number | null;
	endsOn: string;
}

/** The form for a saved rule, or an empty one. */
export function formOf(rule?: ITaskRecurrence | null): IRecurrenceForm {
	return {
		frequency: rule?.frequency ?? 'none',
		interval: rule?.interval || 1,
		weekday: rule?.weekday ?? null,
		monthDay: rule?.monthDay ?? null,
		endsOn: rule?.endsOn ? moment(rule.endsOn).format('YYYY-MM-DD') : ''
	};
}

/**
 * A task's recurrence, as Hubstaff Tasks' Recurring field: none, daily, weekly (optionally on a weekday) or monthly
 * (optionally on a day of the month), every so many, until a date. Once the task is finished, the next one is created
 * with the next due date, and the rule moves to it.
 */
@Component({
	selector: 'ga-task-recurrence',
	standalone: true,
	imports: [CommonModule, FormsModule, NbButtonModule, NbIconModule, NbInputModule, NbSpinnerModule, TranslatePipe],
	templateUrl: './task-recurrence.component.html',
	styleUrls: [
		'../../../../employees/view-employee/view-employee.component.scss',
		'../../../../projects/components/project-quick-look/project-quick-look.component.scss',
		'../../../../projects/components/project-view/project-view-page.component.scss',
		'./task-recurrence.component.scss'
	],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class TaskRecurrenceComponent implements OnChanges {
	private readonly _http = inject(HttpClient);
	private readonly _toastr = inject(ToastrService);
	private readonly _cdr = inject(ChangeDetectorRef);

	@Input() taskId: ID;
	@Input() organization: IOrganization | null = null;
	@Input() canEdit = false;

	readonly frequencies: RecurrenceChoice[] = [
		'none',
		TaskRecurrenceFrequencyEnum.DAILY,
		TaskRecurrenceFrequencyEnum.WEEKLY,
		TaskRecurrenceFrequencyEnum.MONTHLY
	];
	/** Monday first, as in Poland; the values are the rule's (0 is Sunday). */
	readonly weekdays = [1, 2, 3, 4, 5, 6, 0];

	saved: ITaskRecurrence | null = null;
	form: IRecurrenceForm = formOf(null);
	loading = false;
	saving = false;
	/** The rule's form shows only when asked for: otherwise the panel is one line. */
	editing = false;
	private sequence = 0;

	ngOnChanges(changes: SimpleChanges): void {
		if (changes['taskId'] || changes['organization']) void this.load();
	}

	private scope() {
		return { organizationId: this.organization?.id, tenantId: this.organization?.tenantId };
	}

	get dirty(): boolean {
		return JSON.stringify(this.form) !== JSON.stringify(formOf(this.saved));
	}

	/** Nothing to show to someone who cannot set a rule on a task that has none. */
	get hidden(): boolean {
		return !this.loading && !this.saved && !this.canEdit;
	}

	/** The saved rule in a few words: "Every 2 weeks, Monday, until 31.03.2027". */
	get summary(): { key: string; params: Record<string, unknown> } | null {
		const rule = this.saved;
		if (!rule) return null;
		const every = rule.interval > 1 ? 'MANY' : 'ONE';
		const on =
			rule.frequency === TaskRecurrenceFrequencyEnum.WEEKLY && rule.weekday !== null && rule.weekday !== undefined
				? this.weekdayName(rule.weekday)
				: rule.frequency === TaskRecurrenceFrequencyEnum.MONTHLY && rule.monthDay
				? `${rule.monthDay}.`
				: '';
		return {
			key: `TASK_VIEW.RECURRENCE.SUMMARY.${rule.frequency.toUpperCase()}_${every}`,
			params: {
				count: rule.interval,
				on: on ? `, ${on}` : '',
				until: rule.endsOn ? ` · ${moment(rule.endsOn).format('DD.MM.YYYY')}` : ''
			}
		};
	}

	edit(): void {
		this.form = formOf(this.saved);
		this.editing = true;
	}

	cancel(): void {
		this.form = formOf(this.saved);
		this.editing = false;
	}

	weekdayName(day: number): string {
		return moment().day(day).format('dddd');
	}

	async load(): Promise<void> {
		if (!this.taskId || !this.organization) return;
		const sequence = ++this.sequence;
		this.loading = true;
		this._cdr.markForCheck();
		try {
			const rule = await firstValueFrom(
				this._http.get<ITaskRecurrence | null>(`${API_PREFIX}/task-recurrence`, {
					params: toParams({ ...this.scope(), taskId: this.taskId })
				})
			);
			if (sequence !== this.sequence) return;
			this.saved = rule || null;
			this.form = formOf(this.saved);
		} catch {
			if (sequence === this.sequence) {
				this.saved = null;
				this.form = formOf(null);
			}
		} finally {
			if (sequence === this.sequence) {
				this.loading = false;
				this._cdr.markForCheck();
			}
		}
	}

	async save(): Promise<void> {
		if (!this.canEdit || this.saving) return;
		this.saving = true;
		this._cdr.markForCheck();
		try {
			if (this.form.frequency === 'none') {
				if (this.saved) {
					await firstValueFrom(
						this._http.delete(`${API_PREFIX}/task-recurrence`, {
							params: toParams({ ...this.scope(), taskId: this.taskId })
						})
					);
				}
				this.saved = null;
			} else {
				const { frequency, interval, weekday, monthDay, endsOn } = this.form;
				this.saved = await firstValueFrom(
					this._http.put<ITaskRecurrence>(`${API_PREFIX}/task-recurrence`, {
						...this.scope(),
						taskId: this.taskId,
						frequency,
						interval: Math.max(1, Math.floor(Number(interval) || 1)),
						weekday: frequency === TaskRecurrenceFrequencyEnum.WEEKLY ? weekday : null,
						monthDay: frequency === TaskRecurrenceFrequencyEnum.MONTHLY ? monthDay || null : null,
						endsOn: endsOn ? moment(endsOn).endOf('day').toISOString() : null
					})
				);
			}
			this.form = formOf(this.saved);
			this.editing = false;
			this._toastr.success('TASK_VIEW.RECURRENCE.SAVED');
		} catch (error) {
			this._toastr.danger(error);
		} finally {
			this.saving = false;
			this._cdr.markForCheck();
		}
	}
}
