import { ChangeDetectionStrategy, ChangeDetectorRef, Component, DestroyRef, OnInit, inject } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { RouterModule } from '@angular/router';
import { NbButtonModule, NbCheckboxModule, NbIconModule, NbInputModule, NbSpinnerModule } from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { combineLatest, firstValueFrom } from 'rxjs';
import { distinctUntilChanged, filter, map } from 'rxjs/operators';
import * as moment from 'moment-timezone';
import {
	ID,
	IOrganization,
	IOrganizationProject,
	IPhoneNotificationSetup,
	ITaskOverview,
	ITaskOverviewRow,
	PermissionsEnum
} from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { Store, ToastrService } from '@gauzy/ui-core/core';
import {
	EMPTY_FILTERS,
	IOverviewFilters,
	IOverviewGroup,
	IOverviewSummary,
	IPersonLoad,
	ITimeBar,
	OverviewGroupBy,
	filterOptions,
	groupRows,
	hoursLabel,
	matchesFilters,
	summarise,
	timeBars,
	timeScale,
	toCsv,
	workload
} from './task-overview.utils';

/**
 * Tasks → Overview: every task of the organization (kept to the selected project) with who has it, its project's
 * managers, the time estimated, logged and logged this week as bars, the due date and its document. Above the table:
 * tiles for what needs attention and each person's load for the week.
 */
@Component({
	selector: 'ga-task-overview-page',
	standalone: true,
	imports: [
		CommonModule,
		FormsModule,
		RouterModule,
		NbButtonModule,
		NbCheckboxModule,
		NbIconModule,
		NbInputModule,
		NbSpinnerModule,
		TranslatePipe
	],
	templateUrl: './task-overview-page.component.html',
	styleUrls: ['./task-overview-page.component.scss'],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class TaskOverviewPageComponent implements OnInit {
	private readonly _http = inject(HttpClient);
	private readonly _store = inject(Store);
	private readonly _toastr = inject(ToastrService);
	private readonly _cdr = inject(ChangeDetectorRef);
	private readonly _destroyRef = inject(DestroyRef);

	readonly hoursLabel = hoursLabel;

	loading = false;
	rows: ITaskOverviewRow[] = [];
	truncated = false;
	weekStart = moment().startOf('isoWeek').toDate();
	// The filters, grouping and "show done" as the reader left them in this tab: back from a task, the page is the same.
	private readonly remembered = readOverviewState();
	includeDone = this.remembered.includeDone ?? false;
	/** The manager filter, grouping and checkboxes, out of sight until asked for. */
	moreFilters = false;

	filters: IOverviewFilters = { ...EMPTY_FILTERS, ...(this.remembered.filters || {}) };
	groupBy: OverviewGroupBy = this.remembered.groupBy ?? 'none';

	/** What the page draws, worked out once per change rather than on every check. */
	view: {
		groups: IOverviewGroup[];
		shown: ITaskOverviewRow[];
		summary: IOverviewSummary;
		/** The sums of the rows shown, for the table's total line. */
		totals: IOverviewSummary;
		people: IPersonLoad[];
		options: ReturnType<typeof filterOptions>;
		bars: Map<ID, ITimeBar[]>;
	} = this.compute();

	private organization: IOrganization | null = null;
	private projectId: ID | null = null;
	private sequence = 0;

	/** The signed-in person's phone channel (ntfy), once asked for. */
	phone: IPhoneNotificationSetup | null = null;
	phoneOpen = false;

	/** Opens the phone notifications box, reading the person's own channel the first time. */
	async togglePhone(): Promise<void> {
		this.phoneOpen = !this.phoneOpen;
		if (this.phoneOpen && !this.phone) {
			try {
				this.phone = await firstValueFrom(this._http.get<IPhoneNotificationSetup>(`${API_PREFIX}/task-notifications/phone`));
			} catch {
				this.phone = { enabled: false };
			}
		}
		this._cdr.markForCheck();
	}

	async copyPhoneLink(): Promise<void> {
		if (!this.phone?.subscribeUrl) return;
		try {
			await navigator.clipboard.writeText(this.phone.subscribeUrl);
			this._toastr.success('TASKS_PAGE.OVERVIEW.PHONE.COPIED');
		} catch (error) {
			this._toastr.danger(error);
		}
	}

	/** The row whose document link is being typed, and the link. */
	documentFor: ID | null = null;
	documentUrl = '';
	savingDocument = false;

	/** Adding a document link needs the right to edit tasks, as on the task's page. */
	get canEditTasks(): boolean {
		return this._store.hasAnyPermission(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_EDIT);
	}

	startDocument(row: ITaskOverviewRow): void {
		this.documentFor = row.id;
		this.documentUrl = '';
		// The field appears on the next render; put the cursor in it.
		setTimeout(() => (document.querySelector('.doc-input') as HTMLInputElement | null)?.focus());
	}

	cancelDocument(): void {
		this.documentFor = null;
		this.documentUrl = '';
	}

	/** Saves the typed link as the task's document (often once the task is done) and shows it in the row. */
	async saveDocument(row: ITaskOverviewRow): Promise<void> {
		const url = this.documentUrl.trim();
		if (!url || this.savingDocument || !this.organization) return;
		this.savingDocument = true;
		this._cdr.markForCheck();
		try {
			const { id: organizationId, tenantId } = this.organization;
			const link = await firstValueFrom(
				this._http.post<{ name: string; url: string }>(`${API_PREFIX}/task-document-link`, {
					organizationId,
					tenantId,
					taskId: row.id,
					url
				})
			);
			this.rows = this.rows.map((r) => (r.id === row.id ? { ...r, document: { name: link.name, url: link.url } } : r));
			this.cancelDocument();
			this.refresh();
		} catch (error) {
			this._toastr.danger(error);
		} finally {
			this.savingDocument = false;
			this._cdr.markForCheck();
		}
	}

	get canAdd(): boolean {
		return this._store.hasAnyPermission(PermissionsEnum.ALL_ORG_EDIT, PermissionsEnum.ORG_TASK_ADD);
	}

	ngOnInit(): void {
		combineLatest([
			this._store.selectedOrganization$.pipe(filter((organization) => !!organization)),
			this._store.selectedProject$.pipe(
				map((project: IOrganizationProject) => project?.id || null),
				distinctUntilChanged()
			)
		])
			.pipe(takeUntilDestroyed(this._destroyRef))
			.subscribe(([organization, projectId]) => {
				this.organization = organization;
				this.projectId = projectId;
				void this.load();
			});
	}

	async load(): Promise<void> {
		if (!this.organization) return;
		const sequence = ++this.sequence;
		this.loading = true;
		this._cdr.markForCheck();
		try {
			const { id: organizationId, tenantId } = this.organization;
			const overview = await firstValueFrom(
				this._http.get<ITaskOverview>(`${API_PREFIX}/task-overview`, {
					params: toParams({
						organizationId,
						tenantId,
						weekStart: this.weekStart.toISOString(),
						...(this.projectId ? { projectId: this.projectId } : {}),
						...(this.includeDone ? { includeDone: true } : {})
					})
				})
			);
			if (sequence !== this.sequence) return;
			this.rows = overview?.rows || [];
			this.truncated = !!overview?.truncated;
			this.refresh();
		} catch (error) {
			if (sequence === this.sequence) this._toastr.danger(error);
		} finally {
			if (sequence === this.sequence) {
				this.loading = false;
				this._cdr.markForCheck();
			}
		}
	}

	/** Called by every filter control. */
	private saveState(): void {
		writeOverviewState({ filters: this.filters, groupBy: this.groupBy, includeDone: this.includeDone });
	}

	refresh(): void {
		this.saveState();
		this.view = this.compute();
		this._cdr.markForCheck();
	}

	toggleDone(value: boolean): void {
		this.includeDone = value;
		this.saveState();
		void this.load();
	}

	private compute() {
		const shown = (this.rows || []).filter((row) => matchesFilters(row, this.filters || EMPTY_FILTERS));
		const scale = timeScale(shown);
		return {
			shown,
			groups: groupRows(shown, this.groupBy || 'none', '—'),
			summary: summarise(this.rows || [], this.weekStart || new Date()),
			totals: summarise(shown, this.weekStart || new Date()),
			people: workload(this.rows || [], this.weekStart || new Date()),
			options: filterOptions(this.rows || []),
			bars: new Map(shown.map((row) => [row.id, timeBars(row, scale)] as [ID, ITimeBar[]]))
		};
	}

	names(people: { name: string }[]): string {
		return people.map((p) => p.name).join(', ');
	}

	/**
	 * The people of a task as the table shows them: two names at most and "+N" for the rest (the whole list in the
	 * tooltip). A task with a dozen people imported from Hubstaff would otherwise widen the column past the screen.
	 */
	shortNames(people: { name: string }[]): string {
		const names = people.map((p) => p.name).filter(Boolean);
		return names.length > 2 ? `${names.slice(0, 2).join(', ')} +${names.length - 2}` : names.join(', ');
	}

	dueLabel(row: ITaskOverviewRow): string {
		return row.dueDate ? moment(row.dueDate).format('DD.MM.YYYY') : '';
	}

	loadWidth(person: IPersonLoad): string {
		return `${Math.min(100, Math.round(person.share * 100))}%`;
	}

	exportCsv(): void {
		const csv = toCsv(this.view.shown, (row) => this.dueLabel(row));
		const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
		const url = URL.createObjectURL(blob);
		const link = document.createElement('a');
		link.href = url;
		link.download = `przeglad-zadan-${moment().format('YYYY-MM-DD')}.csv`;
		link.click();
		setTimeout(() => URL.revokeObjectURL(url));
	}

	trackRow(_index: number, row: ITaskOverviewRow): ID {
		return row.id;
	}
}

const OVERVIEW_STATE_KEY = 'gauzy.task-overview.state';

interface IOverviewState {
	filters?: Partial<IOverviewFilters>;
	groupBy?: OverviewGroupBy;
	includeDone?: boolean;
}

/** The page's state as left in this tab, or nothing. */
export function readOverviewState(): IOverviewState {
	try {
		const state = JSON.parse(sessionStorage.getItem(OVERVIEW_STATE_KEY) || '{}');
		return state && typeof state === 'object' ? state : {};
	} catch {
		return {};
	}
}

export function writeOverviewState(state: IOverviewState): void {
	try {
		sessionStorage.setItem(OVERVIEW_STATE_KEY, JSON.stringify(state));
	} catch {
		// Storage off: the page starts afresh next time.
	}
}
