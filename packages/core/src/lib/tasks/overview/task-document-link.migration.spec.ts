import '../../core/entities/internal';

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { CreateTaskDocumentLinkTable1791000095200 } from '../../database/migrations/1791000095200-CreateTaskDocumentLinkTable';

const TENANT = '95200000-0000-4000-8000-00000000000a';
const ORGANIZATION = '95200000-0000-4000-8000-0000000000a1';
const TASK = '95200000-0000-4000-8000-0000000000b1';

describe('CreateTaskDocumentLinkTable1791000095200 on SQLite', () => {
	let dataSource: DataSource;
	let file: string;

	const run = async (direction: 'up' | 'down') => {
		const queryRunner = dataSource.createQueryRunner();
		try {
			await new CreateTaskDocumentLinkTable1791000095200()[direction](queryRunner);
		} finally {
			await queryRunner.release();
		}
	};
	const columns = async () =>
		((await dataSource.query(`PRAGMA table_info("task_document_link")`)) as Array<{ name: string }>).map((r) => r.name);

	beforeEach(async () => {
		file = path.join(os.tmpdir(), `gauzy-doclink-${process.pid}-${Date.now()}-${Math.random()}.sqlite3`);
		dataSource = new DataSource({ type: 'better-sqlite3', database: file, entities: [] });
		await dataSource.initialize();
		await dataSource.query('PRAGMA foreign_keys = ON');
		for (const table of ['tenant', 'organization', 'task']) {
			await dataSource.query(`CREATE TABLE "${table}" ("id" varchar PRIMARY KEY NOT NULL)`);
		}
		await dataSource.query(`INSERT INTO "tenant" ("id") VALUES (?)`, [TENANT]);
		await dataSource.query(`INSERT INTO "organization" ("id") VALUES (?)`, [ORGANIZATION]);
		await dataSource.query(`INSERT INTO "task" ("id") VALUES (?)`, [TASK]);
	});

	afterEach(async () => {
		await dataSource?.destroy();
		fs.rmSync(file, { force: true });
	});

	it('creates the table, deletes links with their task, and drops it on down', async () => {
		await run('up');
		await run('up');
		for (const column of ['name', 'url', 'position', 'taskId', 'tenantId', 'organizationId']) {
			expect(await columns()).toContain(column);
		}
		await dataSource.query(
			`INSERT INTO "task_document_link" ("id", "tenantId", "organizationId", "name", "url", "taskId") VALUES ('95200000-0000-4000-8000-0000000000c1', ?, ?, 'Plan.docx', 'https://x/Plan.docx', ?)`,
			[TENANT, ORGANIZATION, TASK]
		);
		await dataSource.query(`DELETE FROM "task" WHERE "id" = ?`, [TASK]);
		expect(await dataSource.query(`SELECT * FROM "task_document_link"`)).toHaveLength(0);

		await run('down');
		expect(await columns()).toHaveLength(0);
	});
});
