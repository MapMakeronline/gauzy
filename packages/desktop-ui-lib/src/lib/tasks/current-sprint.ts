import { IOrganizationSprint, OrganizationSprintStatusEnum } from '@gauzy/contracts';

type SprintDates = Pick<IOrganizationSprint, 'id' | 'status' | 'startDate' | 'endDate'>;

const DAY = 24 * 3600 * 1000;

/**
 * GARD: whether a sprint is over: completed, or its last day has passed (the whole last day still counts, whatever
 * the hour it was saved with). A sprint without an end date is over only when completed. At GARD the weekly sprints
 * are mostly never set to "completed", so last week's sprint stayed in the list of "Add task".
 */
export function isSprintOver(sprint: Pick<SprintDates, 'status' | 'endDate'>, now: Date = new Date()): boolean {
	if (sprint?.status === OrganizationSprintStatusEnum.COMPLETED) {
		return true;
	}
	const end = sprint?.endDate ? new Date(sprint.endDate).getTime() : NaN;
	return end + DAY <= now.getTime();
}

/**
 * GARD: the sprint a task added now goes to, `null` for none (the backlog).
 *
 * The one active sprint when there is exactly one. Otherwise the sprint that is not completed and whose days hold
 * today (its last day to the end, whatever the hour it was saved with): at GARD the weekly sprints are planned ahead
 * and mostly never set to "active". Of several such sprints the one that started last.
 */
export function currentSprint<T extends SprintDates>(sprints: T[] | null | undefined, now: Date = new Date()): T | null {
	const open = (sprints ?? []).filter((sprint) => sprint?.status !== OrganizationSprintStatusEnum.COMPLETED);
	const active = open.filter((sprint) => sprint.status === OrganizationSprintStatusEnum.ACTIVE);
	if (active.length === 1) {
		return active[0];
	}
	const time = (value: Date | string | null | undefined) => (value ? new Date(value).getTime() : NaN);
	const today = (active.length ? active : open)
		.filter((sprint) => {
			const start = time(sprint.startDate);
			const end = time(sprint.endDate);
			return start <= now.getTime() && now.getTime() < end + DAY;
		})
		.sort((a, b) => time(b.startDate) - time(a.startDate));
	return today[0] ?? null;
}
