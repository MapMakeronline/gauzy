import { ID, ITask, ITaskBulkChanges, ITaskViewGroupCount, TaskViewGroupBy } from '@gauzy/contracts';
import { priorityChanges, sizeChanges, statusChanges } from './bulk-undo';
import { groupKeysOf } from './row-groups';
import { taskReferenceOf } from './task-reference';

/** What the columns of a board stand for: a grouping of the view (a view that names none is a board of statuses). */
export type BoardField = Exclude<TaskViewGroupBy, 'none'>;

/** The field a board's columns stand for under a view's grouping. */
export function boardFieldOf(groupBy: TaskViewGroupBy | null | undefined): BoardField {
	return !groupBy || groupBy === 'none' ? 'status' : groupBy;
}

/**
 * The fields a card can be dragged between the columns of: the ones a task holds one value of, which the bulk route
 * sets. A task has several assignees, teams and labels (it shows in each of their columns), so those boards are read
 * only.
 */
export const BOARD_MOVABLE_FIELDS: readonly BoardField[] = ['status', 'priority', 'size', 'project', 'sprint'];

/** The fields whose columns are the organization's records in their own order, empty ones included (a workflow). */
const BOARD_WORKFLOW_FIELDS: readonly BoardField[] = ['status', 'priority', 'size'];

export function isBoardMovable(field: BoardField): boolean {
	return BOARD_MOVABLE_FIELDS.includes(field);
}

/** A card dropped in another column: the task, the field the columns stand for, and the changes that put it there. */
export interface BoardMove {
	taskId: ID;
	field: BoardField;
	changes: ITaskBulkChanges;
}

/** The id of the column of the tasks without a value (`''`, the key the platform counts them under). */
export const BOARD_NO_VALUE = '';

/** A record a column is named by (an option of the filter editor). */
export interface BoardRecord {
	id: ID;
	label: string;
	value?: string;
	color?: string | null;
	order?: number | null;
}

export interface BoardColumn {
	id: string;
	label: string;
	color: string | null;
	/** How many tasks the platform counts in the column, when it counted (the loaded cards may be fewer). */
	count: number | null;
}

export interface BoardPerson {
	id: string;
	name: string;
	imageUrl: string | null;
}

export interface BoardCard {
	/** The task's id; with the column's after a `|` where a task shows in several columns. */
	id: string;
	taskId: ID;
	column: string;
	title: string;
	reference: string | null;
	project: string | null;
	people: BoardPerson[];
	/** The task itself, for what the card shows beside (its due date, as the list shows it). */
	task: ITask;
}

export interface Board {
	field: BoardField;
	movable: boolean;
	columns: BoardColumn[];
	cards: BoardCard[];
}

function personOf(member: NonNullable<ITask['members']>[number]): BoardPerson {
	const user = member.user;
	const name =
		member.fullName ||
		user?.name ||
		[user?.firstName, user?.lastName].filter(Boolean).join(' ') ||
		user?.email ||
		'';
	return { id: String(member.id ?? ''), name: String(name).trim(), imageUrl: user?.imageUrl ?? null };
}

/** The text a task keeps of a workflow field beside its record (`in-progress`): all that older clients wrote. */
function workflowTextOf(task: ITask, field: BoardField): string {
	const text =
		field === 'status'
			? (task.taskStatus?.value ?? task.status)
			: field === 'priority'
				? (task.taskPriority?.value ?? task.priority)
				: (task.taskSize?.value ?? task.size);
	return String(text ?? '');
}

/**
 * The columns a task stands in. A status, priority or size the organization has no record of under the task's id (a
 * task that only names it, or holds a record of another scope) stands in the column of the organization's record of
 * the same name, so the board is one workflow.
 */
function columnKeysOf(task: ITask, field: BoardField, byId: Map<string, BoardRecord>, records: readonly BoardRecord[]) {
	const keys = groupKeysOf(task, field);
	if (!BOARD_WORKFLOW_FIELDS.includes(field) || byId.has(keys[0])) return keys;
	const text = workflowTextOf(task, field);
	const record = text ? records.find((candidate) => candidate.value === text) : undefined;
	return record ? [String(record.id)] : keys;
}

/**
 * The loaded tasks as a board: the columns of the field, and one card per task and column it belongs to.
 *
 * A status, priority or size board shows every record of the organization in its own order (an empty step of the
 * workflow is a column to drop into), then the columns found only among the tasks. The other boards show the groups
 * the platform counted, then those found only among the tasks. The column of the tasks without a value comes last,
 * and only when it holds a task (or the platform counted one).
 */
export function boardOf(
	tasks: readonly ITask[],
	field: BoardField,
	records: readonly BoardRecord[],
	counts: readonly ITaskViewGroupCount[] | null | undefined,
	labelOf: (key: string) => string = () => ''
): Board {
	const movable = isBoardMovable(field);
	const byId = new Map(records.map((record) => [String(record.id), record]));
	const columns = new Map<string, BoardColumn>();
	const add = (key: string, label?: string | null) => {
		if (columns.has(key)) return;
		const record = byId.get(key);
		columns.set(key, {
			id: key,
			label: record?.label || label || labelOf(key),
			color: record?.color ?? null,
			count: null
		});
	};

	const workflow = BOARD_WORKFLOW_FIELDS.includes(field);
	if (workflow) {
		const ordered = [...records].sort(
			(a, b) => (a.order ?? Number.MAX_SAFE_INTEGER) - (b.order ?? Number.MAX_SAFE_INTEGER)
		);
		for (const record of ordered) add(String(record.id));
	}
	for (const count of workflow ? [] : (counts ?? [])) {
		const key = String(count.key ?? '');
		if (key !== BOARD_NO_VALUE) add(key, count.label);
	}

	const cards: BoardCard[] = [];
	let unset = false;
	for (const task of tasks) {
		const keys = columnKeysOf(task, field, byId, records);
		for (const key of keys) {
			if (key === BOARD_NO_VALUE) unset = true;
			else add(key);
			cards.push({
				id: movable ? String(task.id) : `${task.id}|${key}`,
				taskId: task.id as ID,
				column: key,
				title: String(task.title ?? ''),
				reference: taskReferenceOf(task),
				project: task.project?.name ?? null,
				people: (task.members ?? []).map(personOf),
				task
			});
		}
	}

	// The platform counts a workflow field by its record alone, which is not how its tasks stand here: no counts.
	const counted = new Map(
		(workflow ? [] : (counts ?? [])).map((count) => [String(count.key ?? ''), Number(count.count) || 0])
	);
	if (unset || (counted.get(BOARD_NO_VALUE) ?? 0) > 0) {
		columns.set(BOARD_NO_VALUE, { id: BOARD_NO_VALUE, label: labelOf(BOARD_NO_VALUE), color: null, count: null });
	}
	for (const column of columns.values()) column.count = counted.has(column.id) ? counted.get(column.id)! : null;

	return { field, movable, columns: [...columns.values()], cards };
}

/**
 * The changes that put a task in a column: the column's record as the task's status, priority, size, project or
 * sprint. Null where a drop changes nothing the platform takes: a board that is read only, a status, priority or
 * size without a record (a task always has one once set), a column that is not a record of the organization.
 */
export function moveChanges(
	field: BoardField,
	column: string,
	records: readonly BoardRecord[]
): ITaskBulkChanges | null {
	if (!isBoardMovable(field)) return null;
	if (column === BOARD_NO_VALUE) {
		if (field === 'project') return { projectId: null };
		if (field === 'sprint') return { organizationSprintId: null };
		return null;
	}
	const record = records.find((candidate) => String(candidate.id) === column);
	if (!record) return null;
	const named = { id: record.id, value: record.value, name: record.value ?? record.label };
	switch (field) {
		case 'status':
			return statusChanges(named as never);
		case 'priority':
			return priorityChanges(named as never);
		case 'size':
			return sizeChanges(named as never);
		case 'project':
			return { projectId: record.id };
		case 'sprint':
			return { organizationSprintId: record.id };
		default:
			return null;
	}
}
