import { ID } from '@gauzy/contracts';
import { DEFAULT_VIEW, lastViewStorageKey, LastViewStorage, readLastView, viewPath, writeLastView } from './last-view';

const VIEW = '11111111-1111-4111-8111-111111111111' as ID;
const scope = { userId: 'u1', organizationId: 'org' as ID };

function memory(): LastViewStorage & { values: Map<string, string> } {
	const values = new Map<string, string>();
	return {
		values,
		getItem: (key) => values.get(key) ?? null,
		setItem: (key, value) => void values.set(key, value),
		removeItem: (key) => void values.delete(key)
	};
}

describe('the last view a person opened', () => {
	it('is remembered per person and organization, and read back as the view it was', () => {
		const storage = memory();
		writeLastView(storage, scope, { kind: 'saved', id: VIEW });
		expect(readLastView(storage, scope)).toEqual({ kind: 'saved', id: VIEW });
		expect(readLastView(storage, { ...scope, organizationId: 'other' as ID })).toBeNull();
		expect(readLastView(storage, { ...scope, userId: 'u2' })).toBeNull();

		writeLastView(storage, scope, { kind: 'built-in', key: 'overdue' as never });
		expect(readLastView(storage, scope)).toEqual({ kind: 'built-in', key: 'overdue' });
	});

	it('is forgotten when the view is gone, and nothing is kept without a person or an organization', () => {
		const storage = memory();
		writeLastView(storage, scope, { kind: 'saved', id: VIEW });
		writeLastView(storage, scope, null);
		expect(readLastView(storage, scope)).toBeNull();

		expect(lastViewStorageKey({ userId: 'u1' })).toBeNull();
		writeLastView(storage, { userId: null, organizationId: 'org' as ID }, { kind: 'saved', id: VIEW });
		expect(storage.values.size).toBe(0);
	});

	it('reads nothing from what is not a view, and survives a storage that refuses', () => {
		const storage = memory();
		const key = lastViewStorageKey(scope) as string;
		for (const stored of ['saved:not-an-id', 'built-in:someone-else', 'saved:../../admin', 'x']) {
			storage.values.set(key, stored);
			expect(readLastView(storage, scope)).toBeNull();
		}
		const refusing: LastViewStorage = {
			getItem: () => {
				throw new Error('refused');
			},
			setItem: () => {
				throw new Error('refused');
			},
			removeItem: () => undefined
		};
		expect(readLastView(refusing, scope)).toBeNull();
		expect(() => writeLastView(refusing, scope, { kind: 'saved', id: VIEW })).not.toThrow();
		expect(readLastView(null, scope)).toBeNull();
	});

	it('names the route of a view', () => {
		expect(viewPath(DEFAULT_VIEW)).toBe('built-in/mine');
		expect(viewPath({ kind: 'saved', id: VIEW })).toBe(VIEW);
	});
});
