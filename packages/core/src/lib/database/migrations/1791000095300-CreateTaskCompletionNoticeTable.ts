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
interface ITaskCompletionNoticeTableSpec {
	readonly table: string;
	/** The prefix of the names of its base indexes and foreign keys. */
	readonly prefix: string;
	readonly columns: Readonly<Record<MigrationDialect, string>>;
	readonly indexes: readonly MigrationIndexSpec[];
	readonly foreignKeys: readonly MigrationForeignKeySpec[];
}

export const TASK_COMPLETION_NOTICE_TABLE: ITaskCompletionNoticeTableSpec = {
	table: 'task_completion_notice',
	prefix: 'task_completion_notice',
	columns: {
		postgres: `"taskId" uuid NOT NULL`,
		mysql: '`taskId` varchar(36) NOT NULL',
		sqlite: `"taskId" varchar NOT NULL`
	},
	indexes: [{ name: 'UQ_task_completion_notice_task', columns: ['taskId'], unique: true }],
	foreignKeys: [{ name: 'FK_task_completion_notice_task', column: 'taskId', references: 'task', onDelete: 'CASCADE' }]
};

/** The key that serialises concurrent runs of this migration on PostgreSQL. */
const LOCK_KEY = 'gauzy-core:task-completion-notice:migrations';

/**
 * Creates `task_completion_notice`: one row per finished task whose completion was announced to its project's
 * managers, so a finished task saved again is not announced twice. Reopening the task removes its row.
 *
 * Purely additive: one new, empty table with its unique index and foreign keys; nothing existing is touched. Every
 * statement is guarded, so running `up` again issues no DDL. `down` drops the table.
 */
export class CreateTaskCompletionNoticeTable1791000095300 implements MigrationInterface {
	name = 'CreateTaskCompletionNoticeTable1791000095300';

	public async up(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' start running!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await createTableIfMissing(queryRunner, TASK_COMPLETION_NOTICE_TABLE);
		await createIndexes(queryRunner, TASK_COMPLETION_NOTICE_TABLE);
		await addForeignKeys(queryRunner, TASK_COMPLETION_NOTICE_TABLE);
	}

	public async down(queryRunner: QueryRunner): Promise<void> {
		console.log(chalk.yellow(this.name + ' reverting changes!'));

		await lockMigrations(queryRunner, LOCK_KEY);
		await dropTableIfExists(queryRunner, TASK_COMPLETION_NOTICE_TABLE.table);
	}
}

/**
 * Creates the table unless it exists. `IF NOT EXISTS` as well: the API and the worker may boot together, and MySQL
 * takes no migration lock.
 */
async function createTableIfMissing(queryRunner: QueryRunner, spec: ITaskCompletionNoticeTableSpec): Promise<void> {
	if (await queryRunner.hasTable(spec.table)) {
		return;
	}
	const dialect = migrationDialect(queryRunner);
	await queryRunner.query(createTableStatement(dialect, spec));
}

function createTableStatement(dialect: MigrationDialect, spec: ITaskCompletionNoticeTableSpec): string {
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
function sqliteForeignKeys(spec: ITaskCompletionNoticeTableSpec): string {
	const own = spec.foreignKeys.map((foreignKey) => sqliteForeignKeyClause(foreignKey));
	return [sqliteTenantOrganizationForeignKeys(spec.prefix), ...own].join(', ');
}

function sqliteForeignKeyClause(foreignKey: MigrationForeignKeySpec): string {
	const name = quoteIdentifierFor('sqlite', foreignKey.name);
	const column = quoteIdentifierFor('sqlite', foreignKey.column);
	const references = quoteIdentifierFor('sqlite', foreignKey.references);
	return `CONSTRAINT ${name} FOREIGN KEY (${column}) REFERENCES ${references} ("id") ON DELETE ${foreignKey.onDelete} ON UPDATE NO ACTION`;
}

async function createIndexes(queryRunner: QueryRunner, spec: ITaskCompletionNoticeTableSpec): Promise<void> {
	const indexes = [...tenantOrganizationBaseIndexes(spec.prefix), ...spec.indexes];
	for (const index of indexes) {
		await createIndexIfMissing(queryRunner, spec.table, index);
	}
}

/** PostgreSQL and MySQL only: the helper skips SQLite, which declared them with the table. */
async function addForeignKeys(queryRunner: QueryRunner, spec: ITaskCompletionNoticeTableSpec): Promise<void> {
	const foreignKeys = [...tenantOrganizationForeignKeys(spec.prefix), ...spec.foreignKeys];
	for (const foreignKey of foreignKeys) {
		await addForeignKeyIfMissing(queryRunner, spec.table, foreignKey);
	}
}
