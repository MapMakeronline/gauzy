import { ITaskViewFilterGroup } from '@gauzy/contracts';
import { LastViewScope, LastViewStorage, ViewRef, viewPath } from './last-view';
import {
	groupingOf,
	hiddenColumnsIn,
	orderingOf,
	TASK_VIEW_LAYOUTS,
	TaskViewDefinition,
	TaskViewLayout
} from './view-definition';

/**
 * A view's unsaved edits (its filter, grouping, ordering, properties, layout) as the reader left them in this browser
 * tab: opening a task and coming back shows the view as it was, not as saved.
 */
const STORAGE_PREFIX = 'gauzy_task_views_draft';

export function viewDraftStorageKey(scope: LastViewScope, ref: ViewRef): string | null {
	return scope.userId && scope.organizationId
		? `${STORAGE_PREFIX}_${scope.userId}_${scope.organizationId}_${viewPath(ref)}`
		: null;
}

/** The tab's storage, or null where there is none (or it is refused). */
export function tabStorage(): LastViewStorage | null {
	try {
		return typeof sessionStorage === 'undefined' ? null : sessionStorage;
	} catch {
		return null;
	}
}

/**
 * Keeps `draft`, the edits of the view as opened from `base`; a draft without edits is forgotten. The base is kept with
 * it: a view changed since (saved by someone else, or here) opens as it is now, not under an older draft.
 */
export function writeViewDraft(
	storage: LastViewStorage | null,
	scope: LastViewScope,
	ref: ViewRef,
	draft: TaskViewDefinition,
	base: TaskViewDefinition
): void {
	const key = viewDraftStorageKey(scope, ref);
	if (!storage || !key) return;
	try {
		if (JSON.stringify(draft) === JSON.stringify(base)) storage.removeItem(key);
		else storage.setItem(key, JSON.stringify({ base, draft }));
	} catch {
		// Storage full or refused: the view opens as saved next time.
	}
}

/**
 * The draft left for a view opened from `base`, checked field by field; null when none is stored, it was left on
 * another version of the view, or it is not a view's.
 */
export function readViewDraft(
	storage: LastViewStorage | null,
	scope: LastViewScope,
	ref: ViewRef,
	base: TaskViewDefinition
): TaskViewDefinition | null {
	const key = viewDraftStorageKey(scope, ref);
	if (!storage || !key) return null;
	let stored: { base?: unknown; draft?: unknown } | null;
	try {
		stored = JSON.parse(storage.getItem(key) || 'null');
	} catch {
		return null;
	}
	if (!stored || typeof stored !== 'object' || JSON.stringify(stored.base) !== JSON.stringify(base)) return null;
	const raw = stored.draft;
	if (!raw || typeof raw !== 'object') return null;
	const value = raw as Record<string, unknown>;
	const filter = value['filter'];
	const properties = value['properties'];
	return {
		filter: filter && typeof filter === 'object' ? (filter as ITaskViewFilterGroup) : null,
		groupBy: groupingOf(value['groupBy']),
		orderBy: orderingOf(value['orderBy']),
		properties:
			properties && typeof properties === 'object'
				? Object.fromEntries(
						Object.entries(properties as Record<string, unknown>).filter(([, shown]) => typeof shown === 'boolean')
				  ) as Record<string, boolean>
				: {},
		layout: TASK_VIEW_LAYOUTS.includes(value['layout'] as TaskViewLayout) ? (value['layout'] as TaskViewLayout) : 'list',
		hiddenColumns: hiddenColumnsIn(value['hiddenColumns'])
	};
}
