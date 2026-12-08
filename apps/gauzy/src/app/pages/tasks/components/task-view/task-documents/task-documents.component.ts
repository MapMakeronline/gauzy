import { ChangeDetectionStrategy, ChangeDetectorRef, Component, Input, OnChanges, type SimpleChanges, inject } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { HttpClient } from '@angular/common/http';
import { NbButtonModule, NbIconModule, NbInputModule, NbSpinnerModule, NbTooltipModule } from '@nebular/theme';
import { TranslatePipe } from '@ngx-translate/core';
import { firstValueFrom } from 'rxjs';
import { ID, IOrganization, ITaskDocumentLink } from '@gauzy/contracts';
import { API_PREFIX, toParams } from '@gauzy/ui-core/common';
import { ToastrService } from '@gauzy/ui-core/core';

/** Whether an address is a web link the panel may open. */
export function isWebLink(url: string): boolean {
	try {
		const { protocol } = new URL(url.trim());
		return protocol === 'https:' || protocol === 'http:';
	} catch {
		return false;
	}
}

/**
 * A task's documents: links to files in OpenCloud, sheets or PDFs. The first is the one the task overview shows.
 * Who may edit the task adds and removes them.
 */
@Component({
	selector: 'ga-task-documents',
	standalone: true,
	imports: [CommonModule, FormsModule, NbButtonModule, NbIconModule, NbInputModule, NbSpinnerModule, NbTooltipModule, TranslatePipe],
	template: `
		@if (!hidden) {
			<section class="panel project-view-panel" [nbSpinner]="loading" nbSpinnerSize="small" nbSpinnerStatus="basic">
				<header class="panel-header">
					<h5 class="panel-title panel-title--icon">
						<nb-icon icon="file-text-outline" aria-hidden="true"></nb-icon>
						{{ 'TASK_VIEW.DOCUMENTS.TITLE' | translate }}
					</h5>
					@if (canEdit && !adding) {
						<button nbButton ghost size="tiny" (click)="adding = true">
							<nb-icon icon="plus-outline"></nb-icon>{{ 'TASK_VIEW.DOCUMENTS.ADD' | translate }}
						</button>
					}
				</header>
				@if (links.length || adding) {
					<div class="panel-body">
						<ul class="docs">
							@for (link of links; track link.id) {
								<li>
									<a [href]="link.url" target="_blank" rel="noopener noreferrer">{{ link.name }}</a>
									@if (canEdit) {
										<button nbButton ghost size="tiny" [attr.aria-label]="'TASK_VIEW.DOCUMENTS.REMOVE' | translate" [nbTooltip]="'TASK_VIEW.DOCUMENTS.REMOVE' | translate" (click)="remove(link)">
											<nb-icon icon="close-outline"></nb-icon>
										</button>
									}
								</li>
							}
						</ul>
						@if (adding) {
							<div class="docs__form">
								<input nbInput fieldSize="small" type="url" [(ngModel)]="url" [placeholder]="'TASK_VIEW.DOCUMENTS.URL' | translate" [attr.aria-label]="'TASK_VIEW.DOCUMENTS.URL' | translate" (keydown.enter)="add()" (keydown.escape)="adding = false" />
								<input nbInput fieldSize="small" [(ngModel)]="name" [placeholder]="'TASK_VIEW.DOCUMENTS.NAME' | translate" [attr.aria-label]="'TASK_VIEW.DOCUMENTS.NAME' | translate" (keydown.enter)="add()" (keydown.escape)="adding = false" />
								<button nbButton size="small" status="primary" [disabled]="!canAdd" (click)="add()">{{ 'TASK_VIEW.DOCUMENTS.ADD' | translate }}</button>
							</div>
						}
					</div>
				}
			</section>
		}
	`,
	styleUrls: [
		'../../../../employees/view-employee/view-employee.component.scss',
		'../../../../projects/components/project-quick-look/project-quick-look.component.scss',
		'../../../../projects/components/project-view/project-view-page.component.scss'
	],
	styles: [
		`
			:host { display: block; }
			.docs { list-style: none; margin: 0 0 0.5rem; padding: 0; }
			.docs li { display: flex; align-items: center; gap: 0.5rem; padding: 0.2rem 0; overflow-wrap: anywhere; }
			.docs__form { display: flex; flex-wrap: wrap; gap: 0.5rem; }
			.docs__form input { flex: 1 1 12rem; }
			.muted { color: var(--text-hint-color); font-size: 0.8125rem; }
		`
	],
	changeDetection: ChangeDetectionStrategy.OnPush
})
export class TaskDocumentsComponent implements OnChanges {
	private readonly _http = inject(HttpClient);
	private readonly _toastr = inject(ToastrService);
	private readonly _cdr = inject(ChangeDetectorRef);

	@Input() taskId: ID;
	@Input() organization: IOrganization | null = null;
	@Input() canEdit = false;

	links: ITaskDocumentLink[] = [];
	loading = false;
	url = '';
	name = '';
	/** The add form shows only when asked for: a task without documents is one line. */
	adding = false;

	/** Nothing to show to someone who cannot add a document to a task that has none. */
	get hidden(): boolean {
		return !this.loading && !this.links.length && !this.canEdit;
	}

	get canAdd(): boolean {
		return isWebLink(this.url);
	}

	ngOnChanges(changes: SimpleChanges): void {
		if (changes['taskId'] || changes['organization']) void this.load();
	}

	private scope() {
		return { organizationId: this.organization?.id, tenantId: this.organization?.tenantId };
	}

	async load(): Promise<void> {
		if (!this.taskId || !this.organization) return;
		this.loading = true;
		this._cdr.markForCheck();
		try {
			this.links = await firstValueFrom(
				this._http.get<ITaskDocumentLink[]>(`${API_PREFIX}/task-document-link`, {
					params: toParams({ ...this.scope(), taskId: this.taskId })
				})
			);
		} catch {
			this.links = [];
		} finally {
			this.loading = false;
			this._cdr.markForCheck();
		}
	}

	async add(): Promise<void> {
		if (!this.canEdit || !this.canAdd) return;
		try {
			const link = await firstValueFrom(
				this._http.post<ITaskDocumentLink>(`${API_PREFIX}/task-document-link`, {
					...this.scope(),
					taskId: this.taskId,
					url: this.url.trim(),
					...(this.name.trim() ? { name: this.name.trim() } : {})
				})
			);
			this.links = [...this.links, link];
			this.url = '';
			this.name = '';
			this.adding = false;
		} catch (error) {
			this._toastr.danger(error);
		}
		this._cdr.markForCheck();
	}

	async remove(link: ITaskDocumentLink): Promise<void> {
		try {
			await firstValueFrom(this._http.delete(`${API_PREFIX}/task-document-link/${link.id}`, { params: toParams(this.scope()) }));
			this.links = this.links.filter((it) => it.id !== link.id);
		} catch (error) {
			this._toastr.danger(error);
		}
		this._cdr.markForCheck();
	}
}
