import { mySubscription } from './task-follow.component';

describe('task follow', () => {
	it("finds the signed-in person's subscription", () => {
		const subs = [{ id: 's1', employeeId: 'e1' }, { id: 's2', employeeId: 'e2' }] as any;
		expect(mySubscription(subs, 'e2')?.id).toBe('s2');
		expect(mySubscription(subs, 'e3')).toBeUndefined();
		expect(mySubscription(subs, null)).toBeUndefined();
	});
});
