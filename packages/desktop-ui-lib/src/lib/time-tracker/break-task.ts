import { ITask } from '@gauzy/contracts';

/**
 * GARD (decision of the owners, 2026-12-14): a break is a task of the employee called "Przerwa". The employee
 * switches the running timer to it, and back, in the change dialog; after 15 minutes without keyboard and mouse
 * (`IDLE_BREAK_MINUTES` in desktop-lib) the timer switches to it by itself. The only place the name is set.
 */
export const BREAK_TASK_TITLE = 'Przerwa';

/** Where the break task found last is noted, for a switch without a connection. */
const BREAK_TASK_KEY = 'gard.timer.breakTask';

export interface IBreakTask {
	id: string;
	/** `null` for a task without a project. */
	projectId: string | null;
}

/** Letter case, Polish letters and spaces around do not matter: "przerwa", " PRZERWA " and "Przerwą" are alike. */
function normalise(title: unknown): string {
	return String(title ?? '')
		.normalize('NFD')
		.replace(/[̀-ͯ]/g, '')
		.replace(/ł/g, 'l')
		.replace(/Ł/g, 'L')
		.toLowerCase()
		.replace(/\s+/g, ' ')
		.trim();
}

/** Whether a task with this title is a break: the whole title is the name, not a part of it ("Scrum + przerwa" is not). */
export function isBreakTitle(title: unknown): boolean {
	return normalise(title) === normalise(BREAK_TASK_TITLE);
}

const projectOf = (task: ITask): string | null => task.projectId ?? task.project?.id ?? null;

/**
 * The break task among the (open) tasks of the employee, `null` without one.
 *
 * With several: the one of the project the timer runs with (only the task changes then), else the oldest one (the
 * same one every time, whatever order the server lists them in).
 */
export function pickBreakTask(tasks: ITask[] | null | undefined, runningProjectId?: string | null): IBreakTask | null {
	const breaks = (tasks ?? []).filter((task) => task?.id && isBreakTitle(task.title));
	if (!breaks.length) {
		return null;
	}
	const age = (task: ITask) => new Date(task.createdAt ?? 0).getTime() || 0;
	breaks.sort((a, b) => age(a) - age(b) || String(a.id).localeCompare(String(b.id)));
	const picked = (runningProjectId && breaks.find((task) => projectOf(task) === runningProjectId)) || breaks[0];
	return { id: picked.id, projectId: projectOf(picked) };
}

/** Notes the break task of this employee (or that there is none) for a switch without a connection. */
export function rememberBreakTask(employeeId: string, task: IBreakTask | null): void {
	try {
		if (task) {
			localStorage.setItem(BREAK_TASK_KEY, JSON.stringify({ employeeId, ...task }));
		} else {
			localStorage.removeItem(BREAK_TASK_KEY);
		}
	} catch {
		// no storage: a switch without a connection then finds no break task
	}
}

/** The break task noted for this employee, `null` without one. */
export function recallBreakTask(employeeId: string): IBreakTask | null {
	try {
		const noted = JSON.parse(localStorage.getItem(BREAK_TASK_KEY) ?? 'null');
		return noted?.id && noted.employeeId === employeeId ? { id: noted.id, projectId: noted.projectId ?? null } : null;
	} catch {
		return null;
	}
}
