import '../../core/entities/internal';
import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { CreateTaskWorkflowButtonTable1791000095500 } from '../../database/migrations/1791000095500-CreateTaskWorkflowButtonTable';
import { assigneesOf, buttonsFor, nextAssignees } from './task-workflow-button.service';

describe('workflow buttons', () => {
	it('reads the people as stored, and survives bad text', () => {
		expect(assigneesOf('["a","b"]')).toEqual(['a', 'b']);
		expect(assigneesOf('not json')).toEqual([]);
		expect(assigneesOf(null)).toEqual([]);
	});

	it('hands the task on: replaces or adds people, or leaves them', () => {
		expect(nextAssignees(['a'], { assigneeIds: ['b'], replaceAssignees: true })).toEqual(['b']);
		expect(nextAssignees(['a'], { assigneeIds: ['b', 'a'], replaceAssignees: false })).toEqual(['a', 'b']);
		expect(nextAssignees(['a'], { assigneeIds: [], replaceAssignees: true })).toBeNull();
	});

	it("shows a task the buttons of its status, its project's and the organization's, in order", () => {
		const buttons = [
			{ id: '1', fromStatusId: 'open', projectId: null, position: 2 },
			{ id: '2', fromStatusId: 'open', projectId: 'p1', position: 1 },
			{ id: '3', fromStatusId: 'open', projectId: 'p2', position: 0 },
			{ id: '4', fromStatusId: 'review', projectId: 'p1', position: 0 }
		];
		expect(buttonsFor(buttons, 'open', 'p1').map((b) => b.id)).toEqual(['2', '1']);
		expect(buttonsFor(buttons, 'open', null).map((b) => b.id)).toEqual(['1']);
	});
});

describe('CreateTaskWorkflowButtonTable1791000095500 on SQLite', () => {
	let dataSource: DataSource;
	let file: string;
	const run = async (direction: 'up' | 'down') => {
		const queryRunner = dataSource.createQueryRunner();
		try {
			await new CreateTaskWorkflowButtonTable1791000095500()[direction](queryRunner);
		} finally {
			await queryRunner.release();
		}
	};

	beforeEach(async () => {
		file = path.join(os.tmpdir(), `gauzy-wfb-${process.pid}-${Date.now()}-${Math.random()}.sqlite3`);
		dataSource = new DataSource({ type: 'better-sqlite3', database: file, entities: [] });
		await dataSource.initialize();
		await dataSource.query('PRAGMA foreign_keys = ON');
		for (const table of ['tenant', 'organization', 'organization_project', 'task_status']) {
			await dataSource.query(`CREATE TABLE "${table}" ("id" varchar PRIMARY KEY NOT NULL)`);
		}
		await dataSource.query(`INSERT INTO "tenant" ("id") VALUES ('t')`);
		await dataSource.query(`INSERT INTO "organization" ("id") VALUES ('o')`);
		await dataSource.query(`INSERT INTO "task_status" ("id") VALUES ('s1'), ('s2')`);
	});

	afterEach(async () => {
		await dataSource?.destroy();
		fs.rmSync(file, { force: true });
	});

	it('creates the table, deletes a button with its status, and drops it on down', async () => {
		await run('up');
		await run('up');
		await dataSource.query(
			`INSERT INTO "task_workflow_button" ("id", "tenantId", "organizationId", "fromStatusId", "label", "toStatusId") VALUES ('b1', 't', 'o', 's1', 'Do przeglądu', 's2')`
		);
		await dataSource.query(`DELETE FROM "task_status" WHERE "id" = 's2'`);
		expect(await dataSource.query(`SELECT * FROM "task_workflow_button"`)).toHaveLength(0);
		await run('down');
		expect(await dataSource.query(`PRAGMA table_info("task_workflow_button")`)).toHaveLength(0);
	});
});
