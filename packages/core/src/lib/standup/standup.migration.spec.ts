import '../core/entities/internal';

import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { CreateStandupTables1791000095400 } from '../database/migrations/1791000095400-CreateStandupTables';

const TENANT = '95400000-0000-4000-8000-00000000000a';
const ORGANIZATION = '95400000-0000-4000-8000-0000000000a1';
const EMPLOYEE = '95400000-0000-4000-8000-0000000000b1';

describe('CreateStandupTables1791000095400 on SQLite', () => {
	let dataSource: DataSource;
	let file: string;

	const run = async (direction: 'up' | 'down') => {
		const queryRunner = dataSource.createQueryRunner();
		try {
			await new CreateStandupTables1791000095400()[direction](queryRunner);
		} finally {
			await queryRunner.release();
		}
	};
	const update = (id: string) =>
		dataSource.query(
			`INSERT INTO "standup_update" ("id", "tenantId", "organizationId", "date", "answers", "employeeId") VALUES (?, ?, ?, '2026-12-08', '[]', ?)`,
			[id, TENANT, ORGANIZATION, EMPLOYEE]
		);

	beforeEach(async () => {
		file = path.join(os.tmpdir(), `gauzy-standup-${process.pid}-${Date.now()}-${Math.random()}.sqlite3`);
		dataSource = new DataSource({ type: 'better-sqlite3', database: file, entities: [] });
		await dataSource.initialize();
		await dataSource.query('PRAGMA foreign_keys = ON');
		for (const table of ['tenant', 'organization', 'employee']) {
			await dataSource.query(`CREATE TABLE "${table}" ("id" varchar PRIMARY KEY NOT NULL)`);
		}
		await dataSource.query(`INSERT INTO "tenant" ("id") VALUES (?)`, [TENANT]);
		await dataSource.query(`INSERT INTO "organization" ("id") VALUES (?)`, [ORGANIZATION]);
		await dataSource.query(`INSERT INTO "employee" ("id") VALUES (?)`, [EMPLOYEE]);
	});

	afterEach(async () => {
		await dataSource?.destroy();
		fs.rmSync(file, { force: true });
	});

	it('creates both tables, one update per person and day, deleted with the employee', async () => {
		await run('up');
		await run('up');
		await dataSource.query(
			`INSERT INTO "standup_question" ("id", "tenantId", "organizationId", "text") VALUES ('95400000-0000-4000-8000-0000000000c1', ?, ?, 'Co zrobisz?')`,
			[TENANT, ORGANIZATION]
		);
		await update('95400000-0000-4000-8000-0000000000d1');
		await expect(update('95400000-0000-4000-8000-0000000000d2')).rejects.toThrow();

		await dataSource.query(`DELETE FROM "employee" WHERE "id" = ?`, [EMPLOYEE]);
		expect(await dataSource.query(`SELECT * FROM "standup_update"`)).toHaveLength(0);

		await run('down');
		expect(await dataSource.query(`PRAGMA table_info("standup_question")`)).toHaveLength(0);
		expect(await dataSource.query(`PRAGMA table_info("standup_update")`)).toHaveLength(0);
	});
});
