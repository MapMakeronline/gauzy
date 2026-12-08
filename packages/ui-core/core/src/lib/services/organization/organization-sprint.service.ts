import { Injectable } from '@angular/core';
import { HttpClient, HttpErrorResponse } from '@angular/common/http';
import { Observable, throwError } from 'rxjs';
import {
	ID,
	ITask,
	IOrganizationSprint,
	IOrganizationSprintCompleteInput,
	IOrganizationSprintCompleteResult,
	IGetSprintsOptions
} from '@gauzy/contracts';
import { tap, catchError } from 'rxjs/operators';
import { firstValueFrom } from 'rxjs';
import { TranslateService } from '@ngx-translate/core';
import { API_PREFIX } from '@gauzy/ui-core/common';
import { TranslationBaseComponent } from '@gauzy/ui-core/i18n';
import { ToastrService } from '../notification';

@Injectable({
	providedIn: 'root'
})
export class SprintService extends TranslationBaseComponent {
	private readonly API_URL = `${API_PREFIX}/organization-sprint`;

	constructor(readonly _http: HttpClient, readonly toastrService: ToastrService, translateService: TranslateService) {
		super(translateService);
	}

	getAllSprints(findInput: IGetSprintsOptions = {}): Observable<any> {
		const data = JSON.stringify({
			relations: ['tasks'],
			findInput
		});
		return this._http
			.get<any>(this.API_URL, {
				params: { data }
			})
			.pipe(catchError((error) => this.errorHandler(error)));
	}

	/**
	 * The sprints of one project, without their tasks, newest start first (sprints without a start date last).
	 * Errors are left to the caller: a picker shows no sprint rather than a toast.
	 */
	async getProjectSprints(findInput: IGetSprintsOptions & { projectId: string }): Promise<IOrganizationSprint[]> {
		const data = JSON.stringify({ relations: [], findInput });
		const { items = [] } = await firstValueFrom(
			this._http.get<{ items: IOrganizationSprint[] }>(this.API_URL, { params: { data } })
		);
		const startOf = (sprint: IOrganizationSprint) => (sprint.startDate ? new Date(sprint.startDate).getTime() : -Infinity);
		return [...items].sort((a, b) => startOf(b) - startOf(a) || (a.name || '').localeCompare(b.name || ''));
	}

	getById(id: string) {
		return firstValueFrom(this._http.get<ITask>(`${this.API_URL}/${id}`));
	}

	/**
	 * Completes a sprint and rolls its unfinished tasks over: to the next sprint (created when there is none),
	 * to the backlog, or to a named sprint of the same project.
	 */
	completeSprint(id: ID, input: IOrganizationSprintCompleteInput): Promise<IOrganizationSprintCompleteResult> {
		return firstValueFrom(
			this._http.post<IOrganizationSprintCompleteResult>(`${this.API_URL}/${id}/complete`, input)
		);
	}

	createSprint(sprint: IOrganizationSprint): Observable<IOrganizationSprint> {
		return this._http.post<IOrganizationSprint>(this.API_URL, sprint).pipe(
			tap(() => {
				this.toastrService.success(this.getTranslation('SPRINTS_PAGE.SPRINT_ADDED'));
			}),
			catchError((error) => this.errorHandler(error))
		);
	}

	editSprint(sprintId: string, sprint: Partial<IOrganizationSprint>): Observable<IOrganizationSprint> {
		return this._http.put<IOrganizationSprint>(`${this.API_URL}/${sprintId}`, sprint).pipe(
			tap(() => this.toastrService.success(this.getTranslation('SPRINTS_PAGE.SPRINT_UPDATED'))),
			catchError((error) => this.errorHandler(error))
		);
	}

	deleteSprint(id: string): Observable<void> {
		return this._http.delete<void>(`${this.API_URL}/${id}`).pipe(
			tap(() => this.toastrService.success(this.getTranslation('SPRINTS_PAGE.SPRINT_DELETED'))),
			catchError((error) => this.errorHandler(error))
		);
	}

	private errorHandler(error: HttpErrorResponse) {
		this.toastrService.danger(error);
		return throwError(error.message);
	}
}
