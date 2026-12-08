import { MigrationInterface, QueryRunner } from 'typeorm';
import * as chalk from 'chalk';
import {
	addForeignKeyIfMissing,
	createIndexIfMissing,
	dropTableIfExists,
	lockMigrations,
	migrationDialect,
	MigrationDialect,
	MigrationForeignKeySpec,
	MigrationIndexSpec,
	quoteIdentifierFor,
	sqliteTenantOrganizationForeignKeys,
	tenantOrganizationBaseColumns,
	tenantOrganizationBaseIndexes,
	tenantOrganizationForeignKeys
} from '../migration-helpers';

/** One table this migration creates: its own columns per dialect, its indexes and its foreign keys. */
interface IStandupTableSpec {
	readonly table: string;
	/** The prefix of the names of its base indexes and foreign keys. */
	readonly prefix: string;
	readonly columns: Readonly<Record<MigrationDialect, string>>;
	readonly indexes: readonly MigrationIndexSpec[];
	readonly foreignKeys: readonly MigrationForeignKeySpec[];
}

export const STANDUP_QUESTION_TABLE: IStandupTableSpec = {
	table: 'standup_question',
	prefix: 'standup_question',
	columns: {
		postgres: `"text" character varying(500) NOT NULL, "isRequired" boolean NOT NULL DEFAULT false, "flagsBlocker" boolean NOT NULL DEFAULT false, "position" integer NOT NULL DEFAULT 0`,
		mysql: '`text` varchar(500) NOT NULL, `isRequired` tinyint NOT NULL DEFAULT 0, `flagsBlocker` tinyint NOT NULL DEFAULT 0, `position` int NOT NULL DEFAULT 0',
		sqlite: `"text" varchar(500) NOT NULL, "isRequired" boolean NOT NULL DEFAULT (0), "flagsBlocker" boolean NOT NULL DEFAULT (0), "position" integer NOT NULL DEFAULT (0)`
	},
	indexes: [],
	foreignKeys: []
};

export const STANDUP_UPDATE_TABLE: IStandupTableSpec = {
	table: 'standup_update',
	prefix: 'standup_update',
	columns: {
		postgres: `"date" character varying(10) NOT NULL, "answers" text NOT NULL, "hasBlocker" boolean NOT NULL DEFAULT false, "employeeId" uuid NOT NULL`,
		mysql: '`date` varchar(10) NOT NULL, `answers` text NOT NULL, `hasBlocker` tinyint NOT NULL DEFAULT 0, `employeeId` varchar(36) NOT NULL',
		sqlite: `"date" varchar(10) NOT NULL, "answers" text NOT NULL, "hasBlocker" boolean NOT NULL DEFAULT (0), "employeeId" varchar NOT NULL`
	},
	indexes: [
		{ name: 'UQ_standup_update_organization_employee_date', columns: ['organizationId', 'employeeId', 'date'], unique: true },
		{ name: 'IDX_standup_update_date', columns: ['date'] }
	],
	foreignKeys: [{ name: 'FK_standup_update_employee', column: 'employeeId', references: 'employee', onDelete: 'CASCADE' }]
};

/** In creation order. */
export const STANDUP_TABLES: readonly IStandupTableSpec[] = [STANDUP_QUESTION_TABLE, STANDUP_UPDATE_TABLE];

/** The key that serialises concurrent runs of this migration on PostgreSQL. */
const LOCK_KEY = 'gauzy-core:standup:migrations';

/**
 * Creates the stand-up tables (Hubstaff Tasks' stand-ups): `standup_question`, an organization's questions, and
 * `standup_update`, one person's answers for one day (one per person and day; deleted with the employee).
 *
 * Purely additive: two new, empty tables; nothing existing is touched. Every statement is guarded, so running `up`
 * again issues no DDL. `down` drops both.
 */
export class CreateStandupTables1791000095400 implements MigrationInterface {
	name = 'CreateStandupTables1791000095400';

	public async up(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' start running!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		for (const spec of STANDUP_TABLES) {
			await createTableIfMissing(queryRunner, spec);
			await createIndexes(queryRunner, spec);
			await addForeignKeys(queryRunner, spec);
		}
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' reverting changes!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		for (const spec of [...STANDUP_TABLES].reverse()) {
			await dropTableIfExists(queryRunner, spec.table);
		}
	}
}

/**
 * Creates the table unless it exists. `IF NOT EXISTS` as well: the API and the worker may boot together, and MySQL
 * takes no migration lock.
 */
async function createTableIfMissing(queryRunner: QueryRunner, spec: IStandupTableSpec): Promise<void> {
	if (await queryRunner.hasTable(spec.table)) {
		return;
	}
	const dialect = migrationDialect(queryRunner);
	await queryRunner.query(createTableStatement(dialect, spec));
}

function createTableStatement(dialect: MigrationDialect, spec: IStandupTableSpec): string {
	const table = quoteIdentifierFor(dialect, spec.table);
	const columns = `${tenantOrganizationBaseColumns(dialect)}, ${spec.columns[dialect]}`;
	if (dialect === 'mysql') {
		return `CREATE TABLE IF NOT EXISTS ${table} (${columns}, PRIMARY KEY (\`id\`)) ENGINE=InnoDB`;
	}
	if (dialect === 'postgres') {
		const primaryKey = quoteIdentifierFor(dialect, `PK_${spec.prefix}_id`);
		return `CREATE TABLE IF NOT EXISTS ${table} (${columns}, CONSTRAINT ${primaryKey} PRIMARY KEY ("id"))`;
	}
	return `CREATE TABLE IF NOT EXISTS ${table} (${columns}, ${sqliteForeignKeys(spec)})`;
}

/** SQLite declares every foreign key inside `CREATE TABLE`: it cannot add one to an existing table. */
function sqliteForeignKeys(spec: IStandupTableSpec): string {
	const own = spec.foreignKeys.map((foreignKey) => sqliteForeignKeyClause(foreignKey));
	return [sqliteTenantOrganizationForeignKeys(spec.prefix), ...own].join(', ');
}

function sqliteForeignKeyClause(foreignKey: MigrationForeignKeySpec): string {
	const name = quoteIdentifierFor('sqlite', foreignKey.name);
	const column = quoteIdentifierFor('sqlite', foreignKey.column);
	const references = quoteIdentifierFor('sqlite', foreignKey.references);
	return `CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${references} ("id") ON DELETE ${foreignKey.onDelete} ON UPDATE NO ACTION`;
}

async function createIndexes(queryRunner: QueryRunner, spec: IStandupTableSpec): Promise<void> {
	const indexes = [...tenantOrganizationBaseIndexes(spec.prefix), ...spec.indexes];
	for (const index of indexes) {
		await createIndexIfMissing(queryRunner, spec.table, index);
	}
}

/** PostgreSQL and MySQL only: the helper skips SQLite, which declared them with the table. */
async function addForeignKeys(queryRunner: QueryRunner, spec: IStandupTableSpec): Promise<void> {
	const foreignKeys = [...tenantOrganizationForeignKeys(spec.prefix), ...spec.foreignKeys];
	for (const foreignKey of foreignKeys) {
		await addForeignKeyIfMissing(queryRunner, spec.table, foreignKey);
	}
}
