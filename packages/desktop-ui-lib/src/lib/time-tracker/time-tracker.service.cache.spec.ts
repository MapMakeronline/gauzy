/**
 * GARD: the task and project lists of the timer are answered from a cache for one minute (it was 24 hours for
 * tasks and one hour for projects). The timer stays open all day in the tray: a task closed or added in the web
 * app has to show up, or "only open tasks" lists closed ones.
 */
import { of } from 'rxjs';
import { ProjectCacheService } from '../services/project-cache.service';
import { StorageService } from '../services/storage.service';
import { TaskCacheService } from '../services/task-cache.service';
import { TimeTrackerService } from './time-tracker.service';

describe('GARD: list caches of the timer', () => {
	const store: any = { isOffline: false, organizationId: 'o', tenantId: 't' };
	const request = { organizationId: 'o', tenantId: 't', projectId: 'p', employeeId: 'e', take: 10, skip: 1, searchTerm: undefined };

	afterEach(() => {
		jest.useRealTimers();
		localStorage.clear();
		store.isOffline = false;
	});

	function service(http: { get: jest.Mock }) {
		const storage: any = new StorageService();
		return new TimeTrackerService(
			http as any,
			null,
			new TaskCacheService(storage, store),
			null,
			new ProjectCacheService(storage, store),
			null,
			null,
			null,
			null,
			{ info: jest.fn(), error: jest.fn(), log: { info: jest.fn(), warn: jest.fn() } } as any,
			store,
			null,
			null,
			null,
			null
		);
	}

	it('a task marked done on the server is listed as done two minutes later; within the minute the cache answers', async () => {
		jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
		jest.setSystemTime(new Date('2026-12-11T08:00:00Z'));
		let serverStatus = 'open';
		const http = { get: jest.fn(() => of({ items: [{ id: 'task-1', status: serverStatus }], total: 1 })) };
		const timeTracker = service(http);

		const first = await timeTracker.getPaginatedTasks(request as any);
		expect(first.items[0].status).toBe('open');

		serverStatus = 'done'; // closed in the web app
		jest.setSystemTime(new Date('2026-12-11T08:00:30Z'));
		await timeTracker.getPaginatedTasks(request as any);
		expect(http.get).toHaveBeenCalledTimes(1); // the same list opened again right away costs no request

		jest.setSystemTime(new Date('2026-12-11T08:02:00Z'));
		const later = await timeTracker.getPaginatedTasks(request as any);

		expect(http.get).toHaveBeenCalledTimes(2);
		expect(later.items[0].status).toBe('done');
	});

	it('a project added on the server is listed two minutes later', async () => {
		jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
		jest.setSystemTime(new Date('2026-12-11T08:00:00Z'));
		const projects = [{ id: 'p1' }];
		const http = { get: jest.fn(() => of({ items: [...projects], total: projects.length })) };
		const timeTracker = service(http);
		const projectRequest = { organizationId: 'o', tenantId: 't', employeeId: 'e', skip: 1, take: 10 };

		await timeTracker.getPaginatedProjects(projectRequest);
		projects.unshift({ id: 'new-project' });
		jest.setSystemTime(new Date('2026-12-11T08:02:00Z'));
		const later = await timeTracker.getPaginatedProjects(projectRequest);

		expect(http.get).toHaveBeenCalledTimes(2);
		expect(later.items.map((project) => project.id)).toEqual(['new-project', 'p1']);
	});

	it('offline the lists are still answered from the cache, whatever its age', async () => {
		jest.useFakeTimers({ doNotFake: ['nextTick', 'queueMicrotask'] });
		jest.setSystemTime(new Date('2026-12-11T08:00:00Z'));
		const http = { get: jest.fn(() => of({ items: [{ id: 'task-1', status: 'open' }], total: 1 })) };
		const timeTracker = service(http);
		await timeTracker.getPaginatedTasks(request as any);

		store.isOffline = true;
		jest.setSystemTime(new Date('2026-12-11T12:00:00Z'));
		const offline = await timeTracker.getPaginatedTasks(request as any);

		expect(http.get).toHaveBeenCalledTimes(1);
		expect(offline.items).toHaveLength(1);
	});

	it('one task or project can be asked for by its id (a selection no loaded page has)', async () => {
		const http = { get: jest.fn((_url: string, _options: any) => of({ items: [], total: 0 })) };
		const timeTracker = service(http);

		await timeTracker.getPaginatedTasks({ ...request, id: 'task-9', take: 1 } as any);
		await timeTracker.getPaginatedProjects({ organizationId: 'o', tenantId: 't', employeeId: 'e', id: 'p-9', skip: 1, take: 1 });

		const [tasksCall, projectsCall] = http.get.mock.calls;
		expect(tasksCall[0]).toContain('/tasks/pagination');
		expect(tasksCall[1].params.toString()).toContain('where%5Bid%5D=task-9');
		expect(projectsCall[0]).toContain('/organization-projects/pagination');
		expect(projectsCall[1].params.toString()).toContain('where%5Bid%5D=p-9');
	});
});
