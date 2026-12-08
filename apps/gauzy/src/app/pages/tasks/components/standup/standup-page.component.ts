import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { NbButtonModule, NbCheckboxModule, NbIconModule, NbInputModule, NbSpinnerModule } from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { filter } from 'rxjs/operators';
import * as moment from 'moment-timezone';
import { IOrganization, IStandupQuestion, IStandupUpdate, PermissionsEnum } from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { Store, ToastrService } from '@gauzy/ui-core/core';

/** A question as the settings form edits it. */
export interface IQuestionDraft {
	text: string;
	isRequired: boolean;
	flagsBlocker: boolean;
}

/** The answers the form starts with: what the person sent that day, by question, else empty. */
export function draftAnswers(questions: IStandupQuestion[], mine?: IStandupUpdate | null): string[] {
	return questions.map((question, index) => {
		const byId = mine?.answers?.find((a) => a.questionId && a.questionId === question.id);
		return (byId ?? (!question.id ? mine?.answers?.[index] : undefined))?.answer ?? '';
	});
}

/** Whether every required question has an answer. */
export function canSend(questions: IStandupQuestion[], answers: string[]): boolean {
	return questions.every((q, i) => !q.isRequired || !!answers[i]?.trim());
}

/**
 * Tasks → Stand-ups, as Hubstaff Tasks' stand-ups: the day's questions with the signed-in person's answers, and
 * everyone's updates for that day, blocked ones first. Who may edit the organization sets the questions.
 */
@Component({
	selector: 'ga-standup-page',
	standalone: true,
	imports: [CommonModule, FormsModule, NbButtonModule, NbCheckboxModule, NbIconModule, NbInputModule, NbSpinnerModule, TranslatePipe],
	templateUrl: './standup-page.component.html',
	styleUrls: ['./standup-page.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class StandupPageComponent implements OnInit {
	private readonly _http = inject(HttpClient);
	private readonly _store = inject(Store);
	private readonly _toastr = inject(ToastrService);
	private readonly _cdr = inject(ChangeDetectorRef);
	private readonly _destroyRef = inject(DestroyRef);

	day = moment().format('YYYY-MM-DD');
	questions: IStandupQuestion[] = [];
	updates: IStandupUpdate[] = [];
	answers: string[] = [];
	loading = false;
	saving = false;

	editingQuestions = false;
	drafts: IQuestionDraft[] = [];

	private organization: IOrganization | null = null;
	private sequence = 0;

	get canManage(): boolean {
		return this._store.hasAnyPermission(PermissionsEnum.ALL_ORG_EDIT);
	}

	get myEmployeeId(): string | undefined {
		const user = this._store.user;
		return user?.employee?.id || user?.employeeId;
	}

	get mine(): IStandupUpdate | undefined {
		return this.updates.find((u) => u.employeeId === this.myEmployeeId);
	}

	get others(): IStandupUpdate[] {
		return this.updates.filter((u) => u.employeeId !== this.myEmployeeId);
	}

	get sendable(): boolean {
		return !!this.myEmployeeId && canSend(this.questions, this.answers);
	}

	get dayLabel(): string {
		const day = moment(this.day);
		if (day.isSame(moment(), 'day')) return 'TODAY';
		if (day.isSame(moment().subtract(1, 'day'), 'day')) return 'YESTERDAY';
		return '';
	}

	get isFuture(): boolean {
		return moment(this.day).isAfter(moment(), 'day');
	}

	ngOnInit(): void {
		this._store.selectedOrganization$
			.pipe(
				filter((organization) => !!organization),
				takeUntilDestroyed(this._destroyRef)
			)
			.subscribe((organization) => {
				this.organization = organization;
				void this.load();
			});
	}

	private scope() {
		return { organizationId: this.organization?.id, tenantId: this.organization?.tenantId };
	}

	async load(): Promise<void> {
		if (!this.organization) return;
		const sequence = ++this.sequence;
		this.loading = true;
		this._cdr.markForCheck();
		try {
			const [questions, updates] = await Promise.all([
				firstValueFrom(this._http.get<IStandupQuestion[]>(`${API_PREFIX}/standup/questions`, { params: toParams(this.scope()) })),
				firstValueFrom(
					this._http.get<IStandupUpdate[]>(`${API_PREFIX}/standup/updates`, {
						params: toParams({ ...this.scope(), date: this.day })
					})
				)
			]);
			if (sequence !== this.sequence) return;
			this.questions = questions || [];
			this.updates = updates || [];
			this.answers = draftAnswers(this.questions, this.mine);
		} catch (error) {
			if (sequence === this.sequence) this._toastr.danger(error);
		} finally {
			if (sequence === this.sequence) {
				this.loading = false;
				this._cdr.markForCheck();
			}
		}
	}

	shiftDay(days: number): void {
		this.day = moment(this.day).add(days, 'days').format('YYYY-MM-DD');
		void this.load();
	}

	pickDay(value: string): void {
		if (!value) return;
		this.day = value;
		void this.load();
	}

	async send(): Promise<void> {
		if (!this.sendable || this.saving) return;
		this.saving = true;
		this._cdr.markForCheck();
		try {
			await firstValueFrom(
				this._http.put<IStandupUpdate>(`${API_PREFIX}/standup/updates/me`, {
					...this.scope(),
					date: this.day,
					answers: this.questions.map((q, i) => ({ ...(q.id ? { questionId: q.id } : {}), answer: this.answers[i] || '' }))
				})
			);
			this._toastr.success('TASKS_PAGE.STANDUP.SENT');
			await this.load();
		} catch (error) {
			this._toastr.danger(error);
		} finally {
			this.saving = false;
			this._cdr.markForCheck();
		}
	}

	editQuestions(): void {
		this.drafts = this.questions.map(({ text, isRequired, flagsBlocker }) => ({ text, isRequired, flagsBlocker }));
		this.editingQuestions = true;
	}

	addQuestion(): void {
		this.drafts = [...this.drafts, { text: '', isRequired: false, flagsBlocker: false }];
	}

	removeQuestion(index: number): void {
		this.drafts = this.drafts.filter((_, i) => i !== index);
	}

	async saveQuestions(): Promise<void> {
		try {
			this.questions = await firstValueFrom(
				this._http.put<IStandupQuestion[]>(`${API_PREFIX}/standup/questions`, {
					...this.scope(),
					questions: this.drafts.filter((d) => d.text.trim())
				})
			);
			this.answers = draftAnswers(this.questions, this.mine);
			this.editingQuestions = false;
			this._toastr.success('TASKS_PAGE.STANDUP.QUESTIONS_SAVED');
		} catch (error) {
			this._toastr.danger(error);
		}
		this._cdr.markForCheck();
	}

	initials(name?: string): string {
		return (name || '?')
			.split(/\s+/)
			.filter(Boolean)
			.slice(0, 2)
			.map((s) => s[0].toUpperCase())
			.join('');
	}
}
