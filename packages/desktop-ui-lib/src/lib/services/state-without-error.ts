/**
 * GARD: the state of a store as it is kept on disk, without the error of its last request.
 *
 * The state is sent to the main process, and a failed response (`HttpErrorResponse`) cannot be: "An object could not
 * be cloned". The states of all stores are saved together, so one kept error stopped every save after it, until the
 * timer was started again. The store itself keeps its error. For `preStorageUpdate` of Akita's `persistState`.
 */
export function stateWithoutError<T>(_storeName: string, state: T): T {
	return (state as { error?: unknown } | null | undefined)?.error ? { ...state, error: null } : state;
}
