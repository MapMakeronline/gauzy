import { ITaskView } from '@gauzy/contracts';
import {
	DEFAULT_DEFINITION,
	definitionOf,
	displayOptionsOf,
	hiddenColumnsIn,
	hiddenColumnsOf,
	isSameDefinition,
	saveInput,
	TaskViewDefinition,
	withHiddenColumns
} from './view-definition';

describe('hidden board columns', () => {
	const board: TaskViewDefinition = { ...DEFAULT_DEFINITION, properties: {}, layout: 'board' };

	it('reads them from displayOptions, by field, odd values left out', () => {
		expect(
			hiddenColumnsIn({ status: ['blocked', 'backlog', 'blocked', 3], priority: [], nonsense: ['x'], size: 'big' })
		).toEqual({ status: ['backlog', 'blocked'] });
		expect(hiddenColumnsIn(null)).toEqual({});
		expect(hiddenColumnsIn(['status'])).toEqual({});
	});

	it('opens a view with the columns it hides', () => {
		const view = {
			filterOptions: {},
			properties: {},
			displayOptions: { layout: 'board', hiddenColumns: { status: ['s-blocked'] } }
		} as unknown as ITaskView;

		expect(hiddenColumnsOf(definitionOf(view), 'status')).toEqual(['s-blocked']);
		expect(hiddenColumnsOf(definitionOf(view), 'priority')).toEqual([]);
	});

	it('hides and shows columns of one field without touching another', () => {
		const one = withHiddenColumns(board, 'status', ['s-backlog', 's-review']);
		const two = withHiddenColumns(one, 'priority', ['low']);
		const three = withHiddenColumns(two, 'status', []);

		expect(two.hiddenColumns).toEqual({ status: ['s-backlog', 's-review'], priority: ['low'] });
		expect(three.hiddenColumns).toEqual({ priority: ['low'] });
	});

	it('saves them in displayOptions beside what other clients keep there, and drops the key when none is hidden', () => {
		const hidden = withHiddenColumns(board, 'status', ['s-blocked']);

		expect(displayOptionsOf(hidden, { theirs: 1 })).toEqual({
			theirs: 1,
			layout: 'board',
			hiddenColumns: { status: ['s-blocked'] }
		});
		expect(displayOptionsOf(board, { layout: 'board', hiddenColumns: { status: ['s-blocked'] } })).toEqual({
			layout: 'board'
		});
	});

	it('counts as an unsaved change, and a save writes it even when the layout stays', () => {
		const view = {
			id: 'v1',
			version: 3,
			filterOptions: {},
			properties: {},
			displayOptions: { layout: 'board' }
		} as unknown as ITaskView;
		const opened = definitionOf(view);
		const edited = withHiddenColumns(opened, 'status', ['s-blocked']);

		expect(isSameDefinition(opened, edited)).toBe(false);
		expect(isSameDefinition(opened, withHiddenColumns(edited, 'status', []))).toBe(true);
		expect(saveInput(view, edited, { organizationId: 'o1' }).displayOptions).toEqual({
			layout: 'board',
			hiddenColumns: { status: ['s-blocked'] }
		});
		expect('displayOptions' in saveInput(view, opened, { organizationId: 'o1' })).toBe(false);
	});
});
