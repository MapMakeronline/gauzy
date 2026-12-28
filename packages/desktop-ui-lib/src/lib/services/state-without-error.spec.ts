import { HttpErrorResponse, HttpHeaders } from '@angular/common/http';
import { serialize } from 'v8';
import { stateWithoutError } from './state-without-error';

describe('stateWithoutError', () => {
	it('gives a state that can be sent to the main process, and leaves the store as it is', () => {
		const error = new HttpErrorResponse({ status: 500, headers: new HttpHeaders('Content-Type: application/json') });
		const state = { count: 3, error };
		expect(() => serialize(state)).toThrow(/could not be cloned/);

		const saved = stateWithoutError('_recap', state);

		expect(saved).toEqual({ count: 3, error: null });
		expect(() => serialize(saved)).not.toThrow();
		expect(state.error).toBe(error);
	});

	it.each([[{ count: 3, error: null }], [{ count: 3 }], [null], [undefined]])('keeps %p', (state) => {
		expect(stateWithoutError('_recap', state)).toBe(state);
	});
});
