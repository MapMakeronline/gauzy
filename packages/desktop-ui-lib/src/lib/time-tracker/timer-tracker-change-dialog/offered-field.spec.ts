import { BehaviorSubject } from 'rxjs';
import { offeredField } from './offered-field';

function watch(entries: unknown[], running: unknown = null, required = false) {
	const list$ = new BehaviorSubject<unknown[]>(entries);
	const seen: boolean[] = [];
	offeredField(list$, running, required).subscribe((offered) => seen.push(offered));
	return { list$, seen };
}

describe('GARD: the change dialog offers the client and the team only when there is something to offer', () => {
	it('an organization without clients: no field', () => {
		expect(watch([]).seen).toEqual([false]);
		expect(watch(null).seen).toEqual([false]);
	});

	it('an organization with clients: the field is there', () => {
		expect(watch([{ id: 'client-1' }]).seen).toEqual([true]);
	});

	it('the list arrives after the dialog opened: the field appears', () => {
		const { list$, seen } = watch([]);
		list$.next([{ id: 'team-1' }]);
		expect(seen).toEqual([false, true]);
	});

	it('the field stays when a search empties the list', () => {
		const { list$, seen } = watch([{ id: 'client-1' }]);
		list$.next([]);
		list$.next([{ id: 'client-1' }]);
		expect(seen).toEqual([true]);
	});

	it('the timer runs with a value: the field is there even with an empty list', () => {
		expect(watch([], 'client-1').seen).toEqual([true]);
	});

	it('the organization requires the field: it is there, or Apply could never be pressed', () => {
		expect(watch([], null, true).seen).toEqual([true]);
	});
});
