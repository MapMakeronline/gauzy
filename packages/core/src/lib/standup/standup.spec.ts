import { answersFor, isDay, reportsBlocker } from './standup.service';

const questions = [
	{ id: 'q1', text: 'Co zrobiłeś?', isRequired: true, flagsBlocker: false },
	{ id: 'q2', text: 'Co zrobisz dziś?', isRequired: true, flagsBlocker: false },
	{ id: 'q3', text: 'Czy coś Cię blokuje?', isRequired: false, flagsBlocker: true }
];

describe('stand-ups', () => {
	it('checks a day', () => {
		expect(isDay('2026-12-08')).toBe(true);
		expect(isDay('2026-02-30')).toBe(false);
		expect(isDay('8.12.2026')).toBe(false);
	});

	it('tells a real blocker from "nie"', () => {
		expect(reportsBlocker('Czekam na dostęp do serwera')).toBe(true);
		expect(reportsBlocker('Nie.')).toBe(false);
		expect(reportsBlocker('brak')).toBe(false);
		expect(reportsBlocker('')).toBe(false);
	});

	it('keeps each question as asked and flags a blocker', () => {
		const { answers, hasBlocker } = answersFor(questions, [
			{ questionId: 'q2', answer: ' Formularz ' },
			{ questionId: 'q1', answer: 'Import kont' },
			{ questionId: 'q3', answer: 'Czekam na klienta' }
		]);
		expect(answers.map((a) => [a.question, a.answer])).toEqual([
			['Co zrobiłeś?', 'Import kont'],
			['Co zrobisz dziś?', 'Formularz'],
			['Czy coś Cię blokuje?', 'Czekam na klienta']
		]);
		expect(hasBlocker).toBe(true);
	});

	it('takes answers by position for the default questions, which have no id', () => {
		const defaults = questions.map((q) => ({ ...q, id: null }));
		const { answers, hasBlocker } = answersFor(defaults, [{ answer: 'a' }, { answer: 'b' }, { answer: 'nie' }]);
		expect(answers.map((a) => a.answer)).toEqual(['a', 'b', 'nie']);
		expect(hasBlocker).toBe(false);
	});

	it('refuses an update without a required answer', () => {
		expect(() => answersFor(questions, [{ questionId: 'q1', answer: 'x' }])).toThrow(/Co zrobisz dziś/);
	});
});
