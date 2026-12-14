import { Injectable } from '@angular/core';
import { Observable, Subject } from 'rxjs';

/**
 * Asks the timer to start, from outside its own screen (e.g. a task clicked in the task table). The timer
 * starts with the choice its selectors hold then, as from its Start button.
 */
@Injectable({ providedIn: 'root' })
export class TimerStartRequestService {
	private readonly _requests$ = new Subject<void>();

	public get requests$(): Observable<void> {
		return this._requests$.asObservable();
	}

	public request(): void {
		this._requests$.next();
	}
}
