import { TaskBuiltInViewEnum } from '@gauzy/contracts';
import { readViewDraft, viewDraftStorageKey, writeViewDraft } from './view-draft';
import { DEFAULT_DEFINITION } from './view-definition';

const memory = () => {
	const items = new Map<string, string>();
	return {
		getItem: (key: string) => items.get(key) ?? null,
		setItem: (key: string, value: string) => void items.set(key, value),
		removeItem: (key: string) => void items.delete(key)
	};
};

describe('view drafts kept for the tab', () => {
	const scope = { userId: 'u1', organizationId: 'o1' };
	const mine = { kind: 'built-in', key: TaskBuiltInViewEnum.MINE } as const;
	const saved = { kind: 'saved', id: 'v1' } as const;

	it('keeps a view’s edits apart from another view’s and another person’s', () => {
		const storage = memory();
		const draft = { ...DEFAULT_DEFINITION, groupBy: 'sprint' as const, orderBy: { field: 'dueDate' as const, direction: 'asc' as const } };
		const base = { ...DEFAULT_DEFINITION, properties: {} };
		writeViewDraft(storage, scope, mine, draft, base);
		expect(readViewDraft(storage, scope, mine, base)).toEqual(draft);
		expect(readViewDraft(storage, scope, saved, base)).toBeNull();
		expect(readViewDraft(storage, { ...scope, userId: 'u2' }, mine, base)).toBeNull();
		// The view changed since: it opens as it is now.
		expect(readViewDraft(storage, scope, mine, { ...base, layout: 'board' })).toBeNull();
		// No edits left: nothing kept.
		writeViewDraft(storage, scope, mine, base, base);
		expect(readViewDraft(storage, scope, mine, base)).toBeNull();
		expect(viewDraftStorageKey({ userId: null, organizationId: 'o1' }, mine)).toBeNull();
	});

	it('reads only what a view can be', () => {
		const storage = memory();
		const base = { ...DEFAULT_DEFINITION, properties: {} };
		storage.setItem(
			viewDraftStorageKey(scope, saved),
			JSON.stringify({ base, draft: { groupBy: 'nonsense', layout: 'cube', properties: { status: false, x: 'y' } } })
		);
		expect(readViewDraft(storage, scope, saved, base)).toEqual({
			filter: null,
			groupBy: 'none',
			orderBy: { field: 'createdAt', direction: 'desc' },
			properties: { status: false },
			layout: 'list',
			hiddenColumns: {}
		});
		storage.setItem(viewDraftStorageKey(scope, saved), 'not json');
		expect(readViewDraft(storage, scope, saved, base)).toBeNull();
	});
});
