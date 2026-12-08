import { ID, TaskBuiltInViewEnum } from '@gauzy/contracts';
import { TASK_VIEWS_BUILT_IN_SEGMENT } from '../task-views-ui.constants';
import { isBuiltInViewKey } from './view-definition';

/** The view the page shows: one the platform computes, or a saved one. */
export type ViewRef = { kind: 'built-in'; key: TaskBuiltInViewEnum } | { kind: 'saved'; id: ID };

/** Whose last view it is: a person's in an organization (another organization has other views). */
export interface LastViewScope {
	userId?: string | null;
	organizationId?: ID | null;
}

/** The storage the last view is kept in (the browser's `localStorage`, or none where it is refused). */
export type LastViewStorage = Pick<Storage, 'getItem' | 'setItem' | 'removeItem'>;

const STORAGE_PREFIX = 'gauzy_task_views_last';
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The view the Views entry opens when a person has opened none yet. */
export const DEFAULT_VIEW: ViewRef = { kind: 'built-in', key: TaskBuiltInViewEnum.MINE };

export function lastViewStorageKey(scope: LastViewScope): string | null {
	return scope.userId && scope.organizationId ? `${STORAGE_PREFIX}_${scope.userId}_${scope.organizationId}` : null;
}

/** The route of a view under the page (`built-in/mine`, or a saved view's id). */
export function viewPath(ref: ViewRef): string {
	return ref.kind === 'saved' ? String(ref.id) : `${TASK_VIEWS_BUILT_IN_SEGMENT}/${ref.key}`;
}

/** The browser's storage, or null where there is none (or it is refused: private modes, a blocked site). */
export function browserStorage(): LastViewStorage | null {
	try {
		return typeof localStorage === 'undefined' ? null : localStorage;
	} catch {
		return null;
	}
}

/**
 * The view a person opened last in an organization, or null when none is remembered (or what is stored is not a
 * view: a built-in key the platform does not have, something that is not an id).
 */
export function readLastView(storage: LastViewStorage | null, scope: LastViewScope): ViewRef | null {
	const key = lastViewStorageKey(scope);
	if (!storage || !key) return null;
	let stored: string | null = null;
	try {
		stored = storage.getItem(key);
	} catch {
		return null;
	}
	if (!stored) return null;
	if (stored.startsWith('saved:')) {
		const id = stored.slice('saved:'.length);
		return UUID.test(id) ? { kind: 'saved', id: id as ID } : null;
	}
	if (stored.startsWith('built-in:')) {
		const builtIn = stored.slice('built-in:'.length);
		return isBuiltInViewKey(builtIn) ? { kind: 'built-in', key: builtIn } : null;
	}
	return null;
}

/** Remembers the view a person opened (null forgets it: the view is gone). A storage that refuses is left alone. */
export function writeLastView(storage: LastViewStorage | null, scope: LastViewScope, ref: ViewRef | null): void {
	const key = lastViewStorageKey(scope);
	if (!storage || !key) return;
	try {
		if (!ref) storage.removeItem(key);
		else storage.setItem(key, ref.kind === 'saved' ? `saved:${ref.id}` : `built-in:${ref.key}`);
	} catch {
		// Remembering is a convenience: a full or refused storage changes nothing else.
	}
}
