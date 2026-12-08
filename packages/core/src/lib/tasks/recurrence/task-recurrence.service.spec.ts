import '../../core/entities/internal';
import { TaskRecurrenceFrequencyEnum, TaskStatusEnum } from '@gauzy/contracts';
import { TaskRecurrenceService } from './task-recurrence.service';

/** A repository of one rule, whose guarded updates behave as the database's. */
function fakeRepository(rule: any, task: any) {
	const repo: any = {
		rule,
		findOne: jest.fn(async () => (repo.rule ? { ...repo.rule } : null)),
		update: jest.fn(async (criteria: any, change: any) => {
			const current = repo.rule;
			const match = Object.entries(criteria).every(([key, value]: [string, any]) => {
				if (value && typeof value === 'object' && '_type' in value) {
					if (value._type === 'isNull') return current[key] == null;
					if (value._type === 'not') return current[key] != null && current[key] !== value._value;
				}
				return current[key] === value;
			});
			if (!match) return { affected: 0 };
			Object.assign(current, change);
			return { affected: 1 };
		}),
		manager: { getRepository: () => ({ findOne: jest.fn(async () => task) }) }
	};
	return repo;
}

describe('TaskRecurrenceService.rollOver', () => {
	const finished = {
		id: 'task-1',
		title: 'Weekly report',
		status: TaskStatusEnum.DONE,
		dueDate: new Date('2026-12-08T09:00:00Z'),
		members: [],
		teams: [],
		tags: [],
		organizationId: 'o1',
		tenantId: 'te1'
	};
	const rule = () => ({
		id: 'rule-1',
		taskId: 'task-1',
		frequency: TaskRecurrenceFrequencyEnum.WEEKLY,
		interval: 1,
		occurrences: 0,
		lastRolledTaskId: null
	});

	it('creates the next task once and moves the rule to it', async () => {
		const repo = fakeRepository(rule(), finished);
		const commandBus = { execute: jest.fn(async () => ({ id: 'task-2' })) };
		const service = new TaskRecurrenceService(repo, commandBus as any);

		const first = await service.rollOver('task-1', 'te1');

		expect(first).toEqual({ id: 'task-2' });
		expect(commandBus.execute).toHaveBeenCalledTimes(1);
		const created = (commandBus.execute.mock.calls[0] as any[])[0].input;
		expect(created.dueDate.toISOString()).toBe('2026-12-15T09:00:00.000Z');
		expect(repo.rule).toEqual(expect.objectContaining({ taskId: 'task-2', occurrences: 1, lastRolledTaskId: 'task-1' }));

		// The same task heard again (a second status change, another instance): no second task.
		repo.rule.taskId = 'task-1';
		expect(await service.rollOver('task-1', 'te1')).toBeNull();
		expect(commandBus.execute).toHaveBeenCalledTimes(1);
	});

	it('does nothing for an unfinished task or one that does not recur', async () => {
		const commandBus = { execute: jest.fn() };
		const open = new TaskRecurrenceService(
			fakeRepository(rule(), { ...finished, status: TaskStatusEnum.OPEN }),
			commandBus as any
		);
		expect(await open.rollOver('task-1', 'te1')).toBeNull();

		const none = new TaskRecurrenceService(fakeRepository(null, finished), commandBus as any);
		expect(await none.rollOver('task-1', 'te1')).toBeNull();
		expect(commandBus.execute).not.toHaveBeenCalled();
	});

	it('gives the claim back when the task cannot be created', async () => {
		const repo = fakeRepository(rule(), finished);
		const commandBus = { execute: jest.fn(async () => Promise.reject(new Error('down'))) };
		const service = new TaskRecurrenceService(repo, commandBus as any);

		expect(await service.rollOver('task-1', 'te1')).toBeNull();
		expect(repo.rule.lastRolledTaskId).toBeNull();
		expect(repo.rule.taskId).toBe('task-1');
	});
});
