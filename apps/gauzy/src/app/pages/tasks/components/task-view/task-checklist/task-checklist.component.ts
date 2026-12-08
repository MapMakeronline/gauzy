import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, type SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import {
	NbButtonModule,
	NbCheckboxModule,
	NbIconModule,
	NbInputModule,
	NbProgressBarModule,
	NbSpinnerModule,
	NbTooltipModule
} from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import * as moment from 'moment-timezone';
import { ID, IEmployee, IOrganization, ITaskChecklistItem } from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { ToastrService } from '@gauzy/ui-core/core';

/** How many items are done, of how many, and the share as a whole percent. */
export function checklistProgress(items: Pick<ITaskChecklistItem, 'isDone'>[]): {
	done: number;
	total: number;
	percent: number;
} {
	const total = items.length;
	const done = items.filter((item) => item.isDone).length;
	return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

/** The name a checklist item shows for the person it is for. */
export function assigneeName(employee?: IEmployee | null): string {
	const user = employee?.user;
	return user?.name || [user?.firstName, user?.lastName].filter(Boolean).join(' ') || '';
}

/**
 * A task's checklist, as in Hubstaff Tasks: lines ticked off inside the task, each optionally for one of the task's
 * people by a date, with the share done above them. Who may edit the task adds, ticks, renames and removes items.
 */
@Component({
	selector: 'ga-task-checklist',
	standalone: true,
	imports: [
		CommonModule,
		FormsModule,
		NbButtonModule,
		NbCheckboxModule,
		NbIconModule,
		NbInputModule,
		NbProgressBarModule,
		NbSpinnerModule,
		NbTooltipModule,
		TranslatePipe
	],
	templateUrl: './task-checklist.component.html',
	// The task page's panel look, so the checklist sits among its panels as one of them.
	styleUrls: [
		'../../../../employees/view-employee/view-employee.component.scss',
		'../../../../projects/components/project-quick-look/project-quick-look.component.scss',
		'../../../../projects/components/project-view/project-view-page.component.scss',
		'./task-checklist.component.scss'
	],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class TaskChecklistComponent implements OnChanges {
	private readonly _http = inject(HttpClient);
	private readonly _toastr = inject(ToastrService);
	private readonly _cdr = inject(ChangeDetectorRef);

	@Input() taskId: ID;
	@Input() organization: IOrganization | null = null;
	/** The task's people: an item can be for one of them. */
	@Input() members: IEmployee[] = [];
	@Input() canEdit = false;

	items: ITaskChecklistItem[] = [];
	loading = false;
	newTitle = '';
	/** The add field shows once asked for, or while the checklist has items: an empty task stays one line. */
	adding = false;
	/** The item whose title is being edited, and the text so far. */
	editingId: ID | null = null;
	editingTitle = '';
	private sequence = 0;

	/** Nothing to show to someone who cannot add: the panel stays out of the page. */
	get hidden(): boolean {
		return !this.loading && !this.items.length && !this.canEdit;
	}

	startAdding(): void {
		this.adding = true;
		this._cdr.markForCheck();
		setTimeout(() => document.querySelector<HTMLInputElement>('ga-task-checklist .checklist__new')?.focus());
	}

	get progress() {
		return checklistProgress(this.items);
	}

	ngOnChanges(changes: SimpleChanges): void {
		if (changes['taskId'] || changes['organization']) void this.load();
	}

	private scope() {
		return { organizationId: this.organization?.id, tenantId: this.organization?.tenantId };
	}

	async load(): Promise<void> {
		if (!this.taskId || !this.organization) return;
		const sequence = ++this.sequence;
		this.loading = true;
		this._cdr.markForCheck();
		try {
			const items = await firstValueFrom(
				this._http.get<ITaskChecklistItem[]>(`${API_PREFIX}/task-checklist`, {
					params: toParams({ ...this.scope(), taskId: this.taskId })
				})
			);
			if (sequence === this.sequence) this.items = items || [];
		} catch {
			// No checklist on a platform without it, or no permission: the panel stays empty.
			if (sequence === this.sequence) this.items = [];
		} finally {
			if (sequence === this.sequence) {
				this.loading = false;
				this._cdr.markForCheck();
			}
		}
	}

	/** Adds the typed line at the end; the field stays for the next one. */
	async add(): Promise<void> {
		const title = this.newTitle.trim();
		if (!title || !this.canEdit) return;
		try {
			const item = await firstValueFrom(
				this._http.post<ITaskChecklistItem>(`${API_PREFIX}/task-checklist`, {
					...this.scope(),
					taskId: this.taskId,
					title
				})
			);
			this.items = [...this.items, item];
			this.newTitle = '';
		} catch (error) {
			this._toastr.danger(error);
		}
		this._cdr.markForCheck();
	}

	/** Saves a change to an item and shows what the server kept. */
	private async patch(item: ITaskChecklistItem, change: Partial<ITaskChecklistItem>): Promise<void> {
		const before = this.items;
		this.items = this.items.map((it) => (it.id === item.id ? { ...it, ...change } : it));
		this._cdr.markForCheck();
		try {
			const saved = await firstValueFrom(
				this._http.put<ITaskChecklistItem>(`${API_PREFIX}/task-checklist/${item.id}`, { ...this.scope(), ...change })
			);
			this.items = this.items.map((it) => (it.id === item.id ? { ...it, ...saved, assignee: this.memberOf(saved.assigneeId) } : it));
		} catch (error) {
			this.items = before;
			this._toastr.danger(error);
		}
		this._cdr.markForCheck();
	}

	toggle(item: ITaskChecklistItem, isDone: boolean): void {
		if (this.canEdit) void this.patch(item, { isDone });
	}

	startEdit(item: ITaskChecklistItem): void {
		if (!this.canEdit) return;
		this.editingId = item.id;
		this.editingTitle = item.title;
	}

	saveEdit(item: ITaskChecklistItem): void {
		const title = this.editingTitle.trim();
		this.editingId = null;
		if (title && title !== item.title) void this.patch(item, { title });
	}

	setAssignee(item: ITaskChecklistItem, assigneeId: ID | ''): void {
		void this.patch(item, { assigneeId: assigneeId || null });
	}

	setDueDate(item: ITaskChecklistItem, value: string): void {
		void this.patch(item, { dueDate: value ? (moment(value).toDate() as any) : null });
	}

	async remove(item: ITaskChecklistItem): Promise<void> {
		if (!this.canEdit) return;
		try {
			await firstValueFrom(
				this._http.delete(`${API_PREFIX}/task-checklist/${item.id}`, { params: toParams(this.scope()) })
			);
			this.items = this.items.filter((it) => it.id !== item.id);
		} catch (error) {
			this._toastr.danger(error);
		}
		this._cdr.markForCheck();
	}

	memberOf(id?: ID | null): IEmployee | null {
		return (this.members || []).find((member) => member.id === id) || null;
	}

	memberName(member: IEmployee): string {
		return assigneeName(member);
	}

	nameOf(item: ITaskChecklistItem): string {
		return assigneeName(item.assignee || this.memberOf(item.assigneeId));
	}

	dateValue(item: ITaskChecklistItem): string {
		return item.dueDate ? moment(item.dueDate).format('YYYY-MM-DD') : '';
	}

	isOverdue(item: ITaskChecklistItem): boolean {
		return !item.isDone && !!item.dueDate && moment(item.dueDate).isBefore(moment(), 'day');
	}

	trackById(_index: number, item: ITaskChecklistItem): ID {
		return item.id;
	}
}
