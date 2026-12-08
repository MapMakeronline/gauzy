/**
 * 🛑 This import must stay FIRST, before any import that pulls a core service: an entity decorator is undefined when
 * the entity applies it if the graph is entered through anything but the entities.
 */
import '../../core/entities/internal';

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { CreateTaskChecklistItemTable1791000095000 } from '../../database/migrations/1791000095000-CreateTaskChecklistItemTable';

const TIMEOUT = 5 * 60 * 1000;

const TENANT = '95000000-0000-4000-8000-00000000000a';
const ORGANIZATION = '95000000-0000-4000-8000-0000000000a1';
const TASK = '95000000-0000-4000-8000-0000000000b1';
const EMPLOYEE = '95000000-0000-4000-8000-0000000000c1';

function temporaryDatabasePath(): string {
	return path.join(os.tmpdir(), `gauzy-checklist-${process.pid}-${Date.now()}-${Math.random()}.sqlite3`);
}

async function run(dataSource: DataSource, direction: 'up' | 'down'): Promise<void> {
	const queryRunner = dataSource.createQueryRunner();
	try {
		await new CreateTaskChecklistItemTable1791000095000()[direction](queryRunner);
	} finally {
		await queryRunner.release();
	}
}

async function columnsOf(dataSource: DataSource): Promise<string[]> {
	const rows: Array<{ name: string }> = await dataSource.query(`PRAGMA table_info("task_checklist_item")`);
	return rows.map((row) => row.name);
}

describe('CreateTaskChecklistItemTable1791000095000 on SQLite', () => {
	let dataSource: DataSource;
	let file: string;

	beforeEach(async () => {
		file = temporaryDatabasePath();
		dataSource = new DataSource({ type: 'better-sqlite3', database: file, entities: [] });
		await dataSource.initialize();
		await dataSource.query('PRAGMA foreign_keys = ON');
		// The tables the checklist references, reduced to their key.
		for (const table of ['tenant', 'organization', 'task', 'employee']) {
			await dataSource.query(`CREATE TABLE "${table}" ("id" varchar PRIMARY KEY NOT NULL)`);
		}
		await dataSource.query(`INSERT INTO "tenant" ("id") VALUES (?)`, [TENANT]);
		await dataSource.query(`INSERT INTO "organization" ("id") VALUES (?)`, [ORGANIZATION]);
		await dataSource.query(`INSERT INTO "task" ("id") VALUES (?)`, [TASK]);
		await dataSource.query(`INSERT INTO "employee" ("id") VALUES (?)`, [EMPLOYEE]);
	}, TIMEOUT);

	afterEach(async () => {
		await dataSource?.destroy();
		fs.rmSync(file, { force: true });
	});

	const insertItem = (id: string, assigneeId: string | null = EMPLOYEE) =>
		dataSource.query(
			`INSERT INTO "task_checklist_item" ("id", "tenantId", "organizationId", "title", "taskId", "assigneeId") VALUES (?, ?, ?, 'Check the invoice', ?, ?)`,
			[id, TENANT, ORGANIZATION, TASK, assigneeId]
		);

	it('creates the table with its columns and defaults', async () => {
		await run(dataSource, 'up');

		const columns = await columnsOf(dataSource);
		for (const column of ['id', 'tenantId', 'organizationId', 'title', 'isDone', 'position', 'doneAt', 'dueDate', 'taskId', 'assigneeId']) {
			expect(columns).toContain(column);
		}
		await insertItem('95000000-0000-4000-8000-0000000000d1');
		const [row] = await dataSource.query(`SELECT "isDone", "position" FROM "task_checklist_item"`);
		expect(Number(row.isDone)).toBe(0);
		expect(Number(row.position)).toBe(0);
	});

	it('deletes the checklist with its task, and keeps an item whose employee goes', async () => {
		await run(dataSource, 'up');
		await insertItem('95000000-0000-4000-8000-0000000000d1');

		await dataSource.query(`DELETE FROM "employee" WHERE "id" = ?`, [EMPLOYEE]);
		const [kept] = await dataSource.query(`SELECT "assigneeId" FROM "task_checklist_item"`);
		expect(kept.assigneeId).toBeNull();

		await dataSource.query(`DELETE FROM "task" WHERE "id" = ?`, [TASK]);
		const rows = await dataSource.query(`SELECT * FROM "task_checklist_item"`);
		expect(rows).toHaveLength(0);
	});

	it('runs up twice without error and down drops the table', async () => {
		await run(dataSource, 'up');
		await run(dataSource, 'up');
		expect(await columnsOf(dataSource)).not.toHaveLength(0);

		await run(dataSource, 'down');
		expect(await columnsOf(dataSource)).toHaveLength(0);
	});
});
