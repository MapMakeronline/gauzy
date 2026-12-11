import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { DataSource } from 'typeorm';
import { PermissionsEnum, RolesEnum } from '@gauzy/contracts';
import { GrantEmployeeSprintViewPermission1791000095600 } from '../database/migrations/1791000095600-GrantEmployeeSprintViewPermission';
import { DEFAULT_ROLE_PERMISSIONS } from './default-role-permissions';

describe('employees see sprints', () => {
	it('is a default of the employee role for a new tenant', () => {
		const employee = DEFAULT_ROLE_PERMISSIONS.find((r) => r.role === RolesEnum.EMPLOYEE);
		expect(employee.defaultEnabledPermissions).toContain(PermissionsEnum.ORG_SPRINT_VIEW);
	});
});

describe('GrantEmployeeSprintViewPermission1791000095600 on SQLite', () => {
	let dataSource: DataSource;
	let file: string;
	const up = async () => {
		const queryRunner = dataSource.createQueryRunner();
		try {
			await new GrantEmployeeSprintViewPermission1791000095600().up(queryRunner);
		} finally {
			await queryRunner.release();
		}
	};
	const rows = () =>
		dataSource.query(`SELECT "roleId", "enabled" FROM "role_permission" WHERE "permission" = ? ORDER BY "roleId"`, [
			PermissionsEnum.ORG_SPRINT_VIEW
		]);

	beforeEach(async () => {
		file = path.join(os.tmpdir(), `gauzy-esv-${process.pid}-${Date.now()}-${Math.random()}.sqlite3`);
		dataSource = new DataSource({ type: 'better-sqlite3', database: file, entities: [] });
		await dataSource.initialize();
		await dataSource.query(
			`CREATE TABLE "role" ("id" varchar PRIMARY KEY, "tenantId" varchar, "name" varchar, "deletedAt" datetime)`
		);
		await dataSource.query(
			`CREATE TABLE "role_permission" ("id" varchar PRIMARY KEY, "tenantId" varchar, "roleId" varchar, "permission" varchar, "enabled" boolean, "updatedByUserId" varchar, "deletedAt" datetime)`
		);
		await dataSource.query(
			`INSERT INTO "role" VALUES ('e1', 't1', 'EMPLOYEE', NULL), ('e2', 't2', 'EMPLOYEE', NULL), ('e3', 't3', 'EMPLOYEE', NULL), ('v1', 't1', 'VIEWER', NULL)`
		);
		// t2: a reload wrote it switched off, nobody decided; t3: an administrator switched it off.
		await dataSource.query(
			`INSERT INTO "role_permission" VALUES ('r2', 't2', 'e2', '${PermissionsEnum.ORG_SPRINT_VIEW}', 0, NULL, NULL), ('r3', 't3', 'e3', '${PermissionsEnum.ORG_SPRINT_VIEW}', 0, 'u1', NULL)`
		);
	});

	afterEach(async () => {
		await dataSource?.destroy();
		fs.rmSync(file, { force: true });
	});

	it("switches it on for every employee role, keeps a tenant's own choice, gives no other role anything, twice the same", async () => {
		await up();
		const expected = [
			{ roleId: 'e1', enabled: 1 },
			{ roleId: 'e2', enabled: 1 },
			{ roleId: 'e3', enabled: 0 }
		];
		expect(await rows()).toEqual(expected);
		await up();
		expect(await rows()).toEqual(expected);
	});
});
