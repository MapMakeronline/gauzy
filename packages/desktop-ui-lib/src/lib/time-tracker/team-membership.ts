import { IOrganizationTeam, IOrganizationTeamEmployee } from '@gauzy/contracts';

/**
 * GARD: the teams of the timer are the teams the employee is a member of.
 *
 * The server keeps a row per member of a team (`organization_team_employee`). Two things go by that row:
 * - "active task" (`PUT /organization-team-employee/:id/active-task`) is addressed with the id of the ROW. The timer
 *   used to send the id of the employee: for an admin and for a manager of the team the server looks the row up by
 *   that id, finds none, and answers 403 "An error occurred while updating the active task", on every start of the
 *   timer with a team chosen;
 * - a team without such a row for the employee is not theirs: it is not offered, and a team chosen earlier that is
 *   no longer theirs is taken out of the selection.
 */

type Team = Pick<IOrganizationTeam, 'members'> | null | undefined;

/** Whether the row is still in effect (the server reads both flags the same way: stored without them counts). */
function isInEffect(member: Partial<IOrganizationTeamEmployee>): boolean {
	return member.isActive !== false && member.isArchived !== true;
}

/**
 * The employee's membership of the team, or `null`: no such member, a membership no longer in effect, or a team that
 * came without its members.
 */
export function membershipOf(team: Team, employeeId: string | null | undefined): IOrganizationTeamEmployee | null {
	if (!employeeId || !Array.isArray(team?.members)) {
		return null;
	}
	return (
		team.members.find(
			(member) => !!member && (member.employeeId ?? member.employee?.id) === employeeId && isInEffect(member)
		) ?? null
	);
}

/**
 * Whether the team is known not to be the employee's: it came with its members and the employee is not one of them.
 * A team without its members says nothing either way.
 */
export function isTeamOfAnother(team: Team, employeeId: string | null | undefined): boolean {
	return !!employeeId && Array.isArray(team?.members) && !membershipOf(team, employeeId);
}

/** The teams to offer the employee, in the same order: those known to be of others are left out. */
export function teamsOfEmployee<T extends Team>(teams: T[] | null | undefined, employeeId: string | null | undefined): T[] {
	return Array.isArray(teams) ? teams.filter((team) => !!team && !isTeamOfAnother(team, employeeId)) : [];
}
