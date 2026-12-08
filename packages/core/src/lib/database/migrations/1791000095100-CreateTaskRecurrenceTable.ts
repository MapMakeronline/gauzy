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

/** The table this migration creates: its own columns per dialect, its indexes and its foreign keys. */
interface ITaskRecurrenceTableSpec {
	readonly table: string;
	/** The prefix of the names of its base indexes and foreign keys. */
	readonly prefix: string;
	readonly columns: Readonly<Record<MigrationDialect, string>>;
	readonly indexes: readonly MigrationIndexSpec[];
	readonly foreignKeys: readonly MigrationForeignKeySpec[];
}

export const TASK_RECURRENCE_TABLE: ITaskRecurrenceTableSpec = {
	table: 'task_recurrence',
	prefix: 'task_recurrence',
	columns: {
		postgres: `"frequency" character varying(16) NOT NULL, "interval" integer NOT NULL DEFAULT 1, "weekday" integer, "monthDay" integer, "endsOn" TIMESTAMP, "occurrences" integer NOT NULL DEFAULT 0, "lastRolledTaskId" character varying, "taskId" uuid NOT NULL`,
		mysql: '`frequency` varchar(16) NOT NULL, `interval` int NOT NULL DEFAULT 1, `weekday` int NULL, `monthDay` int NULL, `endsOn` datetime NULL, `occurrences` int NOT NULL DEFAULT 0, `lastRolledTaskId` varchar(255) NULL, `taskId` varchar(36) NOT NULL',
		sqlite: `"frequency" varchar(16) NOT NULL, "interval" integer NOT NULL DEFAULT (1), "weekday" integer, "monthDay" integer, "endsOn" datetime, "occurrences" integer NOT NULL DEFAULT (0), "lastRolledTaskId" varchar, "taskId" varchar NOT NULL`
	},
	indexes: [{ name: 'IDX_task_recurrence_task', columns: ['taskId'] }],
	foreignKeys: [{ name: 'FK_task_recurrence_task', column: 'taskId', references: 'task', onDelete: 'CASCADE' }]
};

/** The key that serialises concurrent runs of this migration on PostgreSQL. */
const LOCK_KEY = 'gauzy-core:task-recurrence:migrations';

/**
 * Creates `task_recurrence`: the rules of recurring tasks (Hubstaff Tasks' recurring tasks). A rule sits on the task
 * due next and goes with it when it is deleted.
 *
 * Purely additive: one new, empty table with its index and foreign keys; no existing table, column or row is touched.
 * Every statement is guarded, so running `up` again issues no DDL. `down` drops the table.
 */
export class CreateTaskRecurrenceTable1791000095100 implements MigrationInterface {
	name = 'CreateTaskRecurrenceTable1791000095100';

	public async up(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' start running!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await createTableIfMissing(queryRunner, TASK_RECURRENCE_TABLE);
		await createIndexes(queryRunner, TASK_RECURRENCE_TABLE);
		await addForeignKeys(queryRunner, TASK_RECURRENCE_TABLE);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' reverting changes!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await dropTableIfExists(queryRunner, TASK_RECURRENCE_TABLE.table);
	}
}

/**
 * Creates the table unless it exists. `IF NOT EXISTS` as well: the API and the worker may boot together, and MySQL
 * takes no migration lock.
 */
async function createTableIfMissing(queryRunner: QueryRunner, spec: ITaskRecurrenceTableSpec): Promise<void> {
	if (await queryRunner.hasTable(spec.table)) {
		return;
	}
	const dialect = migrationDialect(queryRunner);
	await queryRunner.query(createTableStatement(dialect, spec));
}

function createTableStatement(dialect: MigrationDialect, spec: ITaskRecurrenceTableSpec): string {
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
function sqliteForeignKeys(spec: ITaskRecurrenceTableSpec): string {
	const own = spec.foreignKeys.map((foreignKey) => sqliteForeignKeyClause(foreignKey));
	return [sqliteTenantOrganizationForeignKeys(spec.prefix), ...own].join(', ');
}

function sqliteForeignKeyClause(foreignKey: MigrationForeignKeySpec): string {
	const name = quoteIdentifierFor('sqlite', foreignKey.name);
	const column = quoteIdentifierFor('sqlite', foreignKey.column);
	const references = quoteIdentifierFor('sqlite', foreignKey.references);
	return `CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${references} ("id") ON DELETE ${foreignKey.onDelete} ON UPDATE NO ACTION`;
}

async function createIndexes(queryRunner: QueryRunner, spec: ITaskRecurrenceTableSpec): Promise<void> {
	const indexes = [...tenantOrganizationBaseIndexes(spec.prefix), ...spec.indexes];
	for (const index of indexes) {
		await createIndexIfMissing(queryRunner, spec.table, index);
	}
}

/** PostgreSQL and MySQL only: the helper skips SQLite, which declared them with the table. */
async function addForeignKeys(queryRunner: QueryRunner, spec: ITaskRecurrenceTableSpec): Promise<void> {
	const foreignKeys = [...tenantOrganizationForeignKeys(spec.prefix), ...spec.foreignKeys];
	for (const foreignKey of foreignKeys) {
		await addForeignKeyIfMissing(queryRunner, spec.table, foreignKey);
	}
}
