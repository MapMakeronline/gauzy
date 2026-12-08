import { ITask, ITaskStatus, TaskStatusEnum } from '@gauzy/contracts';
import { isEpicTaskFinished, summariseEpics } from './task-epics.utils';

describe('epics', () => {
	it('counts a done-like status or a done status record as finished', () => {
		expect(isEpicTaskFinished({ status: TaskStatusEnum.DONE })).toBe(true);
		expect(isEpicTaskFinished({ status: 'Zrobione' as any, taskStatus: { isDone: true } as ITaskStatus })).toBe(true);
		expect(isEpicTaskFinished({ status: TaskStatusEnum.IN_PROGRESS })).toBe(false);
	});

	it('summarises each epic from the tasks whose parent it is', () => {
		const epics = [{ id: 'e1', title: 'Checkout' }, { id: 'e2', title: 'Empty' }] as ITask[];
		const children = [
			{ parentId: 'e1', status: TaskStatusEnum.DONE, estimate: 3600 },
			{ parentId: 'e1', status: TaskStatusEnum.OPEN, estimate: 1800 },
			{ parentId: 'e1', status: TaskStatusEnum.CANCELLED },
			{ parentId: 'other', status: TaskStatusEnum.OPEN, estimate: 99 }
		] as ITask[];

		const [checkout, empty] = summariseEpics(epics, children);

		expect(checkout).toEqual(
			expect.objectContaining({ total: 3, done: 2, open: 1, percent: 67, estimate: 5400 })
		);
		expect(checkout.epic.id).toBe('e1');
		expect(empty).toEqual(expect.objectContaining({ total: 0, done: 0, open: 0, percent: 0, estimate: 0 }));
	});
});
