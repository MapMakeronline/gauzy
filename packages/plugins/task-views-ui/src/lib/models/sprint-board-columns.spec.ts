import { readSprintBoardHidden, sprintBoardColumnsKey, writeSprintBoardHidden } from './sprint-board-columns';

const memory = () => {
	const map = new Map<string, string>();
	return {
		getItem: (key: string) => map.get(key) ?? null,
		setItem: (key: string, value: string) => void map.set(key, value),
		removeItem: (key: string) => void map.delete(key),
		map
	};
};

describe('Sprint tab hidden columns', () => {
	const scope = { userId: 'u1', organizationId: 'o1' };

	it('keeps them by person and organization', () => {
		const storage = memory();
		writeSprintBoardHidden(storage, scope, ['ai-review', 'completed', 'ai-review']);

		expect(readSprintBoardHidden(storage, scope)).toEqual(['ai-review', 'completed']);
		expect(readSprintBoardHidden(storage, { userId: 'u2', organizationId: 'o1' })).toEqual([]);
		expect(sprintBoardColumnsKey({ userId: null, organizationId: 'o1' })).toBeNull();
	});

	it('forgets them when every column shows again, and reads nothing odd', () => {
		const storage = memory();
		writeSprintBoardHidden(storage, scope, ['completed']);
		writeSprintBoardHidden(storage, scope, []);
		expect(storage.map.size).toBe(0);

		storage.setItem(sprintBoardColumnsKey(scope)!, '{not json');
		expect(readSprintBoardHidden(storage, scope)).toEqual([]);
		storage.setItem(sprintBoardColumnsKey(scope)!, JSON.stringify(['a', 3, null]));
		expect(readSprintBoardHidden(storage, scope)).toEqual(['a']);
		expect(readSprintBoardHidden(null, scope)).toEqual([]);
	});
});
