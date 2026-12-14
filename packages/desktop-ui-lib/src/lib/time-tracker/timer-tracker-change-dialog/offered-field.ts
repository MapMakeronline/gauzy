import { distinctUntilChanged, map, Observable, scan } from 'rxjs';

/**
 * GARD: whether the change dialog of a running timer offers a field (the client, the team): the organization
 * requires it, the timer runs with a value of it, or its list has entries. An organization without clients or
 * teams had fields in the dialog that could only stay empty.
 *
 * Once offered, the field stays for as long as the dialog is open: its list is emptied by a search without
 * results, and while it is read again for another project, and the field must not go away under the cursor.
 *
 * @param list$ The entries of the field's list.
 * @param running What the timer runs with (the id selected), if anything.
 * @param required Whether the organization requires the field.
 */
export function offeredField(list$: Observable<unknown[]>, running: unknown, required: boolean): Observable<boolean> {
	return list$.pipe(
		map((entries) => required === true || !!running || (entries?.length ?? 0) > 0),
		scan((offered, now) => offered || now, false),
		distinctUntilChanged()
	);
}
