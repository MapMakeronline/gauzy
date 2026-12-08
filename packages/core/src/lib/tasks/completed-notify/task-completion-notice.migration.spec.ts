import '../../core/entities/internal';

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { CreateTaskCompletionNoticeTable1791000095300 } from '../../database/migrations/1791000095300-CreateTaskCompletionNoticeTable';

const TENANT = '95300000-0000-4000-8000-00000000000a';
const ORGANIZATION = '95300000-0000-4000-8000-0000000000a1';
const TASK = '95300000-0000-4000-8000-0000000000b1';

describe('CreateTaskCompletionNoticeTable1791000095300 on SQLite', () => {
	let dataSource: DataSource;
	let file: string;

	const run = async (direction: 'up' | 'down') => {
		const queryRunner = dataSource.createQueryRunner();
		try {
			await new CreateTaskCompletionNoticeTable1791000095300()[direction](queryRunner);
		} finally {
			await queryRunner.release();
		}
	};
	const insert = (id: string) =>
		dataSource.query(
			`INSERT INTO "task_completion_notice" ("id", "tenantId", "organizationId", "taskId") VALUES (?, ?, ?, ?)`,
			[id, TENANT, ORGANIZATION, TASK]
		);

	beforeEach(async () => {
		file = path.join(os.tmpdir(), `gauzy-notice-${process.pid}-${Date.now()}-${Math.random()}.sqlite3`);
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

	it('keeps one notice per task, deletes it with the task, and drops the table on down', async () => {
		await run('up');
		await run('up');
		await insert('95300000-0000-4000-8000-0000000000c1');
		await expect(insert('95300000-0000-4000-8000-0000000000c2')).rejects.toThrow();

		await dataSource.query(`DELETE FROM "task" WHERE "id" = ?`, [TASK]);
		expect(await dataSource.query(`SELECT * FROM "task_completion_notice"`)).toHaveLength(0);

		await run('down');
		expect(await dataSource.query(`PRAGMA table_info("task_completion_notice")`)).toHaveLength(0);
	});
});
