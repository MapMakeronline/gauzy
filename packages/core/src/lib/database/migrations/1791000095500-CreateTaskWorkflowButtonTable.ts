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
interface ITaskWorkflowButtonTableSpec {
	readonly table: string;
	/** The prefix of the names of its base indexes and foreign keys. */
	readonly prefix: string;
	readonly columns: Readonly<Record<MigrationDialect, string>>;
	readonly indexes: readonly MigrationIndexSpec[];
	readonly foreignKeys: readonly MigrationForeignKeySpec[];
}

export const TASK_WORKFLOW_BUTTON_TABLE: ITaskWorkflowButtonTableSpec = {
	table: 'task_workflow_button',
	prefix: 'task_workflow_button',
	columns: {
		postgres: `"projectId" uuid, "fromStatusId" uuid NOT NULL, "label" character varying(60) NOT NULL, "toStatusId" uuid NOT NULL, "assigneeIds" text, "replaceAssignees" boolean NOT NULL DEFAULT false, "position" integer NOT NULL DEFAULT 0`,
		mysql: '`projectId` varchar(36) NULL, `fromStatusId` varchar(36) NOT NULL, `label` varchar(60) NOT NULL, `toStatusId` varchar(36) NOT NULL, `assigneeIds` text NULL, `replaceAssignees` tinyint NOT NULL DEFAULT 0, `position` int NOT NULL DEFAULT 0',
		sqlite: `"projectId" varchar, "fromStatusId" varchar NOT NULL, "label" varchar(60) NOT NULL, "toStatusId" varchar NOT NULL, "assigneeIds" text, "replaceAssignees" boolean NOT NULL DEFAULT (0), "position" integer NOT NULL DEFAULT (0)`
	},
	indexes: [
		{ name: 'IDX_task_workflow_button_project', columns: ['projectId'] },
		{ name: 'IDX_task_workflow_button_from_status', columns: ['fromStatusId'] }
	],
	foreignKeys: [
		{ name: 'FK_task_workflow_button_project', column: 'projectId', references: 'organization_project', onDelete: 'CASCADE' },
		{ name: 'FK_task_workflow_button_from_status', column: 'fromStatusId', references: 'task_status', onDelete: 'CASCADE' },
		{ name: 'FK_task_workflow_button_to_status', column: 'toStatusId', references: 'task_status', onDelete: 'CASCADE' }
	]
};

/** The key that serialises concurrent runs of this migration on PostgreSQL. */
const LOCK_KEY = 'gauzy-core:task-workflow-button:migrations';

/**
 * Creates `task_workflow_button`: workflow buttons (Hubstaff Tasks' workflows). A button goes with its project and
 * with either of its statuses.
 *
 * Purely additive: one new, empty table; nothing existing is touched. Every statement is guarded, so running `up`
 * again issues no DDL. `down` drops the table.
 */
export class CreateTaskWorkflowButtonTable1791000095500 implements MigrationInterface {
	name = 'CreateTaskWorkflowButtonTable1791000095500';

	public async up(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' start running!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await createTableIfMissing(queryRunner, TASK_WORKFLOW_BUTTON_TABLE);
		await createIndexes(queryRunner, TASK_WORKFLOW_BUTTON_TABLE);
		await addForeignKeys(queryRunner, TASK_WORKFLOW_BUTTON_TABLE);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' reverting changes!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await dropTableIfExists(queryRunner, TASK_WORKFLOW_BUTTON_TABLE.table);
	}
}

/**
 * Creates the table unless it exists. `IF NOT EXISTS` as well: the API and the worker may boot together, and MySQL
 * takes no migration lock.
 */
async function createTableIfMissing(queryRunner: QueryRunner, spec: ITaskWorkflowButtonTableSpec): Promise<void> {
	if (await queryRunner.hasTable(spec.table)) {
		return;
	}
	const dialect = migrationDialect(queryRunner);
	await queryRunner.query(createTableStatement(dialect, spec));
}

function createTableStatement(dialect: MigrationDialect, spec: ITaskWorkflowButtonTableSpec): string {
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
function sqliteForeignKeys(spec: ITaskWorkflowButtonTableSpec): string {
	const own = spec.foreignKeys.map((foreignKey) => sqliteForeignKeyClause(foreignKey));
	return [sqliteTenantOrganizationForeignKeys(spec.prefix), ...own].join(', ');
}

function sqliteForeignKeyClause(foreignKey: MigrationForeignKeySpec): string {
	const name = quoteIdentifierFor('sqlite', foreignKey.name);
	const column = quoteIdentifierFor('sqlite', foreignKey.column);
	const references = quoteIdentifierFor('sqlite', foreignKey.references);
	return `CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${references} ("id") ON DELETE ${foreignKey.onDelete} ON UPDATE NO ACTION`;
}

async function createIndexes(queryRunner: QueryRunner, spec: ITaskWorkflowButtonTableSpec): Promise<void> {
	const indexes = [...tenantOrganizationBaseIndexes(spec.prefix), ...spec.indexes];
	for (const index of indexes) {
		await createIndexIfMissing(queryRunner, spec.table, index);
	}
}

/** PostgreSQL and MySQL only: the helper skips SQLite, which declared them with the table. */
async function addForeignKeys(queryRunner: QueryRunner, spec: ITaskWorkflowButtonTableSpec): Promise<void> {
	const foreignKeys = [...tenantOrganizationForeignKeys(spec.prefix), ...spec.foreignKeys];
	for (const foreignKey of foreignKeys) {
		await addForeignKeyIfMissing(queryRunner, spec.table, foreignKey);
	}
}
