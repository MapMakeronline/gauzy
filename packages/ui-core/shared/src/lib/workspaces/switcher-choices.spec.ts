import { initialsOf, isRealLogo, switcherChoices, switcherLabel } from './switcher-choices';

/** [GARD] One switcher in the top-left corner for the workspace and the organization. */
describe('switcher-choices', () => {
	describe('initialsOf', () => {
		it('takes the first letters of up to two words', () => {
			expect(initialsOf('Biuro GARD')).toBe('BG');
			expect(initialsOf('MapMaker')).toBe('M');
			expect(initialsOf('GARD - test przelacznika')).toBe('GT');
			expect(initialsOf('łódzkie biuro')).toBe('ŁB');
		});
		it('is empty for an empty name', () => {
			expect(initialsOf('')).toBe('');
			expect(initialsOf(null)).toBe('');
			expect(initialsOf('  - ')).toBe('');
		});
	});

	describe('isRealLogo', () => {
		it('drops empty values, the default svg and API placeholders', () => {
			expect(isRealLogo('')).toBe(false);
			expect(isRealLogo(undefined)).toBe(false);
			expect(isRealLogo('/assets/images/default.svg')).toBe(false);
			expect(isRealLogo('http://localhost:3901/api/placeholder/330x300/8b72ff?text=M')).toBe(false);
		});
		it('keeps a real image', () => {
			expect(isRealLogo('https://czas-api.biurogard.com/public/logo.png')).toBe(true);
		});
	});

	describe('switcherChoices', () => {
		it('puts the current one first, marks it, and sorts the rest by Polish name', () => {
			const rows = switcherChoices(
				[
					{ id: '3', name: 'Łódź' },
					{ id: '1', name: 'MapMaker' },
					{ id: '2', name: 'Lublin' },
					{ id: '4', name: 'Biuro GARD' }
				],
				'1'
			);
			expect(rows.map((r) => r.name)).toEqual(['MapMaker', 'Biuro GARD', 'Lublin', 'Łódź']);
			expect(rows.map((r) => r.current)).toEqual([true, false, false, false]);
		});

		it('drops duplicates and entries without an id, and names nameless ones by id', () => {
			const rows = switcherChoices([{ id: 'a', name: 'A' }, { id: 'a', name: 'A again' }, null, { id: '', name: 'x' }, { id: 'b', name: ' ' }], null);
			expect(rows.map((r) => [r.id, r.name])).toEqual([
				['a', 'A'],
				['b', 'b']
			]);
			expect(rows.every((r) => !r.current)).toBe(true);
		});

		it('keeps a real logo and drops placeholders', () => {
			const [real, placeholder] = switcherChoices(
				[
					{ id: '1', name: 'A', imageUrl: 'https://x/logo.png' },
					{ id: '2', name: 'B', imageUrl: 'http://x/api/placeholder/1x1' }
				],
				null
			);
			expect(real.imageUrl).toBe('https://x/logo.png');
			expect(placeholder.imageUrl).toBeUndefined();
			expect(placeholder.initials).toBe('B');
		});

		it('handles a missing list', () => {
			expect(switcherChoices(undefined as any, 'x')).toEqual([]);
		});
	});

	describe('switcherLabel', () => {
		it('names the organization first and the workspace under it', () => {
			expect(switcherLabel('GARD - test przelacznika', 'MapMaker')).toEqual({
				title: 'GARD - test przelacznika',
				workspace: 'MapMaker'
			});
		});
		it('does not repeat the name when organization and workspace are called the same', () => {
			expect(switcherLabel('MapMaker', 'MapMaker')).toEqual({ title: 'MapMaker', workspace: null });
		});
		it('falls back to the workspace before an organization is picked', () => {
			expect(switcherLabel('', 'Biuro GARD')).toEqual({ title: 'Biuro GARD', workspace: null });
			expect(switcherLabel(null, null)).toEqual({ title: '', workspace: null });
		});
	});
});
