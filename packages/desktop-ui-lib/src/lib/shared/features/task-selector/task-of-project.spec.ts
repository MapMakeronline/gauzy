import { isTaskOfProject } from './task-of-project';

describe('GARD: isTaskOfProject', () => {
	it('a task of the project goes with it', () => {
		expect(isTaskOfProject({ projectId: 'p1' }, 'p1')).toBe(true);
		expect(isTaskOfProject({ projectId: undefined, project: { id: 'p1' } }, 'p1')).toBe(true);
	});

	it('a task of another project, or of no project, does not go with a project', () => {
		expect(isTaskOfProject({ projectId: 'p2' }, 'p1')).toBe(false);
		expect(isTaskOfProject({ projectId: null }, 'p1')).toBe(false);
		expect(isTaskOfProject({ projectId: undefined, project: { id: 'p2' } }, 'p1')).toBe(false);
	});

	it('without a task or without a project there is nothing to compare', () => {
		expect(isTaskOfProject(null, 'p1')).toBe(true);
		expect(isTaskOfProject(undefined, 'p1')).toBe(true);
		expect(isTaskOfProject({ projectId: 'p2' }, null)).toBe(true);
		expect(isTaskOfProject({ projectId: 'p2' }, '')).toBe(true);
	});

	it('a task whose project is not known yet (only its id is) is not refused', () => {
		expect(isTaskOfProject({} as any, 'p1')).toBe(true);
	});
});
