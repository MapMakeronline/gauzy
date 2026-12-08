import '../../core/entities/internal';
import { TaskStatusEnum } from '@gauzy/contracts';
import { RequestContext } from '../../core/context';
import { employeeTopic, ntfyConfig, phoneSetup, publishToNtfy } from './ntfy';
import { statusChanged } from './task-completed-notify.listener';
import {
	TaskCompletedNotifyService,
	completionReceivers,
	isCompletedTask,
	isTaskCompletedNotifyEnabled
} from './task-completed-notify.service';

describe('task completion notices: who hears', () => {
	it("tells the project's managers, not the person who finished it", () => {
		expect(completionReceivers(true, ['m1', 'm2', 'actor'], ['a1'], 'actor')).toEqual(['m1', 'm2']);
	});

	it('tells the other assignees of a task with no project, or nobody', () => {
		expect(completionReceivers(false, [], ['a1', 'actor', 'a1'], 'actor')).toEqual(['a1']);
		expect(completionReceivers(false, [], ['actor'], 'actor')).toEqual([]);
		expect(completionReceivers(true, [], ['a1'], 'actor')).toEqual([]);
	});

	it('knows a finished task, a status change and the switch', () => {
		expect(isCompletedTask({ status: TaskStatusEnum.DONE })).toBe(true);
		expect(isCompletedTask({ status: 'open', taskStatus: { isDone: true } })).toBe(true);
		expect(isCompletedTask({ status: TaskStatusEnum.IN_PROGRESS })).toBe(false);
		expect(statusChanged({ status: TaskStatusEnum.DONE } as any)).toBe(true);
		expect(statusChanged({ title: 'x' } as any)).toBe(false);
		expect(isTaskCompletedNotifyEnabled({})).toBe(true);
		expect(isTaskCompletedNotifyEnabled({ GAUZY_TASK_COMPLETED_NOTIFY_ENABLED: 'false' })).toBe(false);
	});
});

describe('task completion notices: phones (ntfy)', () => {
	it('is off without a server or a secret', () => {
		expect(ntfyConfig({})).toBeNull();
		expect(ntfyConfig({ GAUZY_NTFY_URL: 'http://ntfy' })).toBeNull();
		expect(phoneSetup(null, 't', 'e')).toEqual({ enabled: false });
	});

	it('gives each employee a stable, unguessable topic and a subscribe link', () => {
		const config = ntfyConfig({
			GAUZY_NTFY_URL: 'http://ntfy/',
			GAUZY_NTFY_PUBLIC_URL: 'https://powiadomienia.example.com/',
			GAUZY_NTFY_TOPIC_SECRET: 's3cret'
		});
		const topic = employeeTopic('s3cret', 't1', 'e1');
		expect(topic).toMatch(/^gauzy-[0-9a-f]{24}$/);
		expect(employeeTopic('s3cret', 't1', 'e1')).toBe(topic);
		expect(employeeTopic('s3cret', 't1', 'e2')).not.toBe(topic);
		expect(employeeTopic('other', 't1', 'e1')).not.toBe(topic);
		expect(phoneSetup(config, 't1', 'e1')).toEqual({
			enabled: true,
			server: 'https://powiadomienia.example.com',
			topic,
			subscribeUrl: `https://powiadomienia.example.com/${topic}`
		});
	});

	it('publishes JSON with the token', async () => {
		const fetchImpl = jest.fn(async () => ({ ok: true, status: 200 }) as Response);
		await publishToNtfy(
			{ url: 'http://ntfy', publicUrl: 'http://ntfy', token: 'tk', secret: 's' },
			'gauzy-abc',
			{ title: 'Ukończono: STR-41', message: 'Anna ukończyła…' },
			fetchImpl as any
		);
		const [url, init] = fetchImpl.mock.calls[0] as any[];
		expect(url).toBe('http://ntfy');
		expect(init.headers.Authorization).toBe('Bearer tk');
		expect(JSON.parse(init.body)).toEqual({ topic: 'gauzy-abc', title: 'Ukończono: STR-41', message: 'Anna ukończyła…' });
	});
});

describe('TaskCompletedNotifyService.onStatusChanged', () => {
	const task = (status: string) => ({
		id: 'task-1',
		title: 'Formularz',
		prefix: 'STR',
		number: 41,
		status,
		organizationId: 'o1',
		projectId: 'p1',
		project: { name: 'Strona www' },
		members: [{ id: 'actor' }]
	});

	function setup(current: any) {
		const notices = new Set<string>();
		const repo: any = {
			insert: jest.fn(async ({ taskId }) => {
				if (notices.has(taskId)) throw new Error('duplicate key');
				notices.add(taskId);
			}),
			delete: jest.fn(async ({ taskId }) => notices.delete(taskId)),
			manager: {
				getRepository: (entity: any) => ({
					findOne: jest.fn(async () => (entity.name === 'Task' ? current.task : null)),
					find: jest.fn(async () => [{ employeeId: 'boss' }, { employeeId: 'actor' }])
				})
			}
		};
		const notifications = { publishNotificationEvent: jest.fn() };
		jest.spyOn(RequestContext, 'currentEmployeeId').mockReturnValue('actor');
		jest.spyOn(RequestContext, 'currentUser').mockReturnValue({ firstName: 'Anna', lastName: 'Kowalska' } as any);
		return { service: new TaskCompletedNotifyService(repo, notifications as any), notifications, notices };
	}

	afterEach(() => jest.restoreAllMocks());

	it('tells the project manager once per completion, again after a reopening', async () => {
		const current: any = { task: task(TaskStatusEnum.DONE) };
		const { service, notifications } = setup(current);

		expect(await service.onStatusChanged('task-1', 't1')).toEqual(['boss']);
		const [input] = notifications.publishNotificationEvent.mock.calls[0];
		expect(input).toEqual(expect.objectContaining({ receiverEmployeeId: 'boss', entityId: 'task-1' }));
		expect(input.message).toBe('Anna Kowalska ukończył(a) zadanie STR-41 Formularz w projekcie Strona www.');

		// Saved again while finished: no second notice.
		expect(await service.onStatusChanged('task-1', 't1')).toEqual([]);

		// Reopened, then finished again: a new notice.
		current.task = task(TaskStatusEnum.OPEN);
		expect(await service.onStatusChanged('task-1', 't1')).toEqual([]);
		current.task = task(TaskStatusEnum.DONE);
		expect(await service.onStatusChanged('task-1', 't1')).toEqual(['boss']);
		expect(notifications.publishNotificationEvent).toHaveBeenCalledTimes(2);
	});

	it('says nothing about an unfinished task', async () => {
		const { service, notifications } = setup({ task: task(TaskStatusEnum.IN_PROGRESS) });
		expect(await service.onStatusChanged('task-1', 't1')).toEqual([]);
		expect(notifications.publishNotificationEvent).not.toHaveBeenCalled();
	});
});
