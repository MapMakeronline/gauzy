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
interface ITaskDocumentLinkTableSpec {
	readonly table: string;
	/** The prefix of the names of its base indexes and foreign keys. */
	readonly prefix: string;
	readonly columns: Readonly<Record<MigrationDialect, string>>;
	readonly indexes: readonly MigrationIndexSpec[];
	readonly foreignKeys: readonly MigrationForeignKeySpec[];
}

export const TASK_DOCUMENT_LINK_TABLE: ITaskDocumentLinkTableSpec = {
	table: 'task_document_link',
	prefix: 'task_document_link',
	columns: {
		postgres: `"name" character varying(255) NOT NULL, "url" character varying(2000) NOT NULL, "position" integer NOT NULL DEFAULT 0, "taskId" uuid NOT NULL`,
		mysql: '`name` varchar(255) NOT NULL, `url` varchar(2000) NOT NULL, `position` int NOT NULL DEFAULT 0, `taskId` varchar(36) NOT NULL',
		sqlite: `"name" varchar(255) NOT NULL, "url" varchar(2000) NOT NULL, "position" integer NOT NULL DEFAULT (0), "taskId" varchar NOT NULL`
	},
	indexes: [{ name: 'IDX_task_document_link_task', columns: ['taskId'] }],
	foreignKeys: [{ name: 'FK_task_document_link_task', column: 'taskId', references: 'task', onDelete: 'CASCADE' }]
};

/** The key that serialises concurrent runs of this migration on PostgreSQL. */
const LOCK_KEY = 'gauzy-core:task-document-link:migrations';

/**
 * Creates `task_document_link`: links from tasks to documents, the Document column of the task overview. A link goes
 * with its task.
 *
 * Purely additive: one new, empty table with its index and foreign keys; no existing table, column or row is touched.
 * Every statement is guarded, so running `up` again issues no DDL. `down` drops the table.
 */
export class CreateTaskDocumentLinkTable1791000095200 implements MigrationInterface {
	name = 'CreateTaskDocumentLinkTable1791000095200';

	public async up(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' start running!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await createTableIfMissing(queryRunner, TASK_DOCUMENT_LINK_TABLE);
		await createIndexes(queryRunner, TASK_DOCUMENT_LINK_TABLE);
		await addForeignKeys(queryRunner, TASK_DOCUMENT_LINK_TABLE);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' reverting changes!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await dropTableIfExists(queryRunner, TASK_DOCUMENT_LINK_TABLE.table);
	}
}

/**
 * Creates the table unless it exists. `IF NOT EXISTS` as well: the API and the worker may boot together, and MySQL
 * takes no migration lock.
 */
async function createTableIfMissing(queryRunner: QueryRunner, spec: ITaskDocumentLinkTableSpec): Promise<void> {
	if (await queryRunner.hasTable(spec.table)) {
		return;
	}
	const dialect = migrationDialect(queryRunner);
	await queryRunner.query(createTableStatement(dialect, spec));
}

function createTableStatement(dialect: MigrationDialect, spec: ITaskDocumentLinkTableSpec): string {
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
function sqliteForeignKeys(spec: ITaskDocumentLinkTableSpec): string {
	const own = spec.foreignKeys.map((foreignKey) => sqliteForeignKeyClause(foreignKey));
	return [sqliteTenantOrganizationForeignKeys(spec.prefix), ...own].join(', ');
}

function sqliteForeignKeyClause(foreignKey: MigrationForeignKeySpec): string {
	const name = quoteIdentifierFor('sqlite', foreignKey.name);
	const column = quoteIdentifierFor('sqlite', foreignKey.column);
	const references = quoteIdentifierFor('sqlite', foreignKey.references);
	return `CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${references} ("id") ON DELETE ${foreignKey.onDelete} ON UPDATE NO ACTION`;
}

async function createIndexes(queryRunner: QueryRunner, spec: ITaskDocumentLinkTableSpec): Promise<void> {
	const indexes = [...tenantOrganizationBaseIndexes(spec.prefix), ...spec.indexes];
	for (const index of indexes) {
		await createIndexIfMissing(queryRunner, spec.table, index);
	}
}

/** PostgreSQL and MySQL only: the helper skips SQLite, which declared them with the table. */
async function addForeignKeys(queryRunner: QueryRunner, spec: ITaskDocumentLinkTableSpec): Promise<void> {
	const foreignKeys = [...tenantOrganizationForeignKeys(spec.prefix), ...spec.foreignKeys];
	for (const foreignKey of foreignKeys) {
		await addForeignKeyIfMissing(queryRunner, spec.table, foreignKey);
	}
}
