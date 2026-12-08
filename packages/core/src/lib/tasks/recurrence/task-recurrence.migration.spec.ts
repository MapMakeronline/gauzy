import '../../core/entities/internal';

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { CreateTaskRecurrenceTable1791000095100 } from '../../database/migrations/1791000095100-CreateTaskRecurrenceTable';

const TENANT = '95100000-0000-4000-8000-00000000000a';
const ORGANIZATION = '95100000-0000-4000-8000-0000000000a1';
const TASK = '95100000-0000-4000-8000-0000000000b1';

describe('CreateTaskRecurrenceTable1791000095100 on SQLite', () => {
	let dataSource: DataSource;
	let file: string;

	const run = async (direction: 'up' | 'down') => {
		const queryRunner = dataSource.createQueryRunner();
		try {
			await new CreateTaskRecurrenceTable1791000095100()[direction](queryRunner);
		} finally {
			await queryRunner.release();
		}
	};
	const columns = async () =>
		((await dataSource.query(`PRAGMA table_info("task_recurrence")`)) as Array<{ name: string }>).map((row) => row.name);

	beforeEach(async () => {
		file = path.join(os.tmpdir(), `gauzy-recurrence-${process.pid}-${Date.now()}-${Math.random()}.sqlite3`);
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

	it('creates the table, deletes a rule with its task, and drops it on down', async () => {
		await run('up');
		await run('up');
		for (const column of ['frequency', 'interval', 'weekday', 'monthDay', 'endsOn', 'occurrences', 'lastRolledTaskId', 'taskId']) {
			expect(await columns()).toContain(column);
		}
		await dataSource.query(
			`INSERT INTO "task_recurrence" ("id", "tenantId", "organizationId", "frequency", "taskId") VALUES ('95100000-0000-4000-8000-0000000000c1', ?, ?, 'weekly', ?)`,
			[TENANT, ORGANIZATION, TASK]
		);
		const [row] = await dataSource.query(`SELECT "interval", "occurrences" FROM "task_recurrence"`);
		expect(Number(row.interval)).toBe(1);
		expect(Number(row.occurrences)).toBe(0);

		await dataSource.query(`DELETE FROM "task" WHERE "id" = ?`, [TASK]);
		expect(await dataSource.query(`SELECT * FROM "task_recurrence"`)).toHaveLength(0);

		await run('down');
		expect(await columns()).toHaveLength(0);
	});
});
