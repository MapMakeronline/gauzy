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
interface ITaskChecklistTableSpec {
	readonly table: string;
	/** The prefix of the names of its base indexes and foreign keys. */
	readonly prefix: string;
	readonly columns: Readonly<Record<MigrationDialect, string>>;
	readonly indexes: readonly MigrationIndexSpec[];
	readonly foreignKeys: readonly MigrationForeignKeySpec[];
}

export const TASK_CHECKLIST_ITEM_TABLE: ITaskChecklistTableSpec = {
	table: 'task_checklist_item',
	prefix: 'task_checklist_item',
	columns: {
		postgres: `"title" character varying(500) NOT NULL, "isDone" boolean NOT NULL DEFAULT false, "position" integer NOT NULL DEFAULT 0, "doneAt" TIMESTAMP, "dueDate" TIMESTAMP, "taskId" uuid NOT NULL, "assigneeId" uuid`,
		mysql: '`title` varchar(500) NOT NULL, `isDone` tinyint NOT NULL DEFAULT 0, `position` int NOT NULL DEFAULT 0, `doneAt` datetime NULL, `dueDate` datetime NULL, `taskId` varchar(36) NOT NULL, `assigneeId` varchar(36) NULL',
		sqlite: `"title" varchar(500) NOT NULL, "isDone" boolean NOT NULL DEFAULT (0), "position" integer NOT NULL DEFAULT (0), "doneAt" datetime, "dueDate" datetime, "taskId" varchar NOT NULL, "assigneeId" varchar`
	},
	indexes: [
		{ name: 'IDX_task_checklist_item_task', columns: ['taskId'] },
		{ name: 'IDX_task_checklist_item_assignee', columns: ['assigneeId'] }
	],
	foreignKeys: [
		{ name: 'FK_task_checklist_item_task', column: 'taskId', references: 'task', onDelete: 'CASCADE' },
		{ name: 'FK_task_checklist_item_assignee', column: 'assigneeId', references: 'employee', onDelete: 'SET NULL' }
	]
};

/** The key that serialises concurrent runs of this migration on PostgreSQL. */
const LOCK_KEY = 'gauzy-core:task-checklist:migrations';

/**
 * Creates `task_checklist_item`: the checklists inside tasks (Hubstaff Tasks' checklists). Deleting a task deletes
 * its checklist; removing an employee leaves their items for no one.
 *
 * Purely additive: one new, empty table with its indexes and foreign keys; no existing table, column or row is
 * touched. Every statement is guarded, so running `up` again issues no DDL. `down` drops the table.
 */
export class CreateTaskChecklistItemTable1791000095000 implements MigrationInterface {
	name = 'CreateTaskChecklistItemTable1791000095000';

	public async up(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' start running!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await createTableIfMissing(queryRunner, TASK_CHECKLIST_ITEM_TABLE);
		await createIndexes(queryRunner, TASK_CHECKLIST_ITEM_TABLE);
		await addForeignKeys(queryRunner, TASK_CHECKLIST_ITEM_TABLE);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' reverting changes!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await dropTableIfExists(queryRunner, TASK_CHECKLIST_ITEM_TABLE.table);
	}
}

/**
 * Creates the table unless it exists. `IF NOT EXISTS` as well: the API and the worker may boot together, and MySQL
 * takes no migration lock.
 */
async function createTableIfMissing(queryRunner: QueryRunner, spec: ITaskChecklistTableSpec): Promise<void> {
	if (await queryRunner.hasTable(spec.table)) {
		return;
	}
	const dialect = migrationDialect(queryRunner);
	await queryRunner.query(createTableStatement(dialect, spec));
}

function createTableStatement(dialect: MigrationDialect, spec: ITaskChecklistTableSpec): string {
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
function sqliteForeignKeys(spec: ITaskChecklistTableSpec): string {
	const own = spec.foreignKeys.map((foreignKey) => sqliteForeignKeyClause(foreignKey));
	return [sqliteTenantOrganizationForeignKeys(spec.prefix), ...own].join(', ');
}

function sqliteForeignKeyClause(foreignKey: MigrationForeignKeySpec): string {
	const name = quoteIdentifierFor('sqlite', foreignKey.name);
	const column = quoteIdentifierFor('sqlite', foreignKey.column);
	const references = quoteIdentifierFor('sqlite', foreignKey.references);
	return `CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${references} ("id") ON DELETE ${foreignKey.onDelete} ON UPDATE NO ACTION`;
}

async function createIndexes(queryRunner: QueryRunner, spec: ITaskChecklistTableSpec): Promise<void> {
	const indexes = [...tenantOrganizationBaseIndexes(spec.prefix), ...spec.indexes];
	for (const index of indexes) {
		await createIndexIfMissing(queryRunner, spec.table, index);
	}
}

/** PostgreSQL and MySQL only: the helper skips SQLite, which declared them with the table. */
async function addForeignKeys(queryRunner: QueryRunner, spec: ITaskChecklistTableSpec): Promise<void> {
	const foreignKeys = [...tenantOrganizationForeignKeys(spec.prefix), ...spec.foreignKeys];
	for (const foreignKey of foreignKeys) {
		await addForeignKeyIfMissing(queryRunner, spec.table, foreignKey);
	}
}
