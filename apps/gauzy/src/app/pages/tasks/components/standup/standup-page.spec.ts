import { IStandupQuestion } from '@gauzy/contracts';
import { canSend, draftAnswers } from './standup-page.component';

const questions = [
	{ id: 'q1', text: 'A', isRequired: true, flagsBlocker: false, position: 0 },
	{ id: 'q2', text: 'B', isRequired: false, flagsBlocker: true, position: 1 }
] as IStandupQuestion[];

describe('stand-up page', () => {
	it('starts from what the person sent, by question', () => {
		const mine = { answers: [{ questionId: 'q2', question: 'B', answer: 'nic' }, { questionId: 'q1', question: 'A', answer: 'x' }] } as any;
		expect(draftAnswers(questions, mine)).toEqual(['x', 'nic']);
		expect(draftAnswers(questions, null)).toEqual(['', '']);
	});

	it('takes the default questions by position', () => {
		const defaults = questions.map((q) => ({ ...q, id: null }));
		expect(draftAnswers(defaults, { answers: [{ question: 'A', answer: 'a' }, { question: 'B', answer: 'b' }] } as any)).toEqual(['a', 'b']);
	});

	it('needs the required answers', () => {
		expect(canSend(questions, ['', 'x'])).toBe(false);
		expect(canSend(questions, ['ok', ''])).toBe(true);
	});
});
