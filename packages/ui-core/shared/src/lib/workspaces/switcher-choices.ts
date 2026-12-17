/**
 * [GARD] Pure helpers behind the one switcher in the sidebar's top-left corner ("Obszar roboczy"), which
 * now picks BOTH the workspace (tenant) and the organization inside it. Kept free of Angular so the
 * ordering, the "current" mark and the initials are unit-tested on their own.
 */

/** One row of the switcher: a workspace or an organization. */
export interface SwitcherChoice {
	id: string;
	name: string;
	/** Up to two letters for the round avatar when there is no logo. */
	initials: string;
	/** The row the user is in now: shown with a check mark and not clickable. */
	current: boolean;
	/** Logo URL, when the row has a real one (placeholders are dropped). */
	imageUrl?: string;
}

/** Up to two upper-case initials of a name ("Biuro GARD" → "BG", "MapMaker" → "M"). */
export function initialsOf(name: string | null | undefined): string {
	const words = (name || '')
		.replace(/[^\p{L}\p{N}\s]+/gu, ' ')
		.trim()
		.split(/\s+/)
		.filter(Boolean);
	return words
		.slice(0, 2)
		.map((word) => Array.from(word)[0])
		.join('')
		.toUpperCase();
}

/** Whether a logo URL is worth an <img>: not empty and not the default placeholder. */
export function isRealLogo(url: string | null | undefined): boolean {
	const value = (url || '').trim();
	if (!value) {
		return false;
	}
	return !/(^|\/)assets\/images\/default\.svg$/i.test(value) && !/\/api\/placeholder\//i.test(value);
}

/**
 * The rows of a list: unique by id, nameless entries dropped, the current one first, the rest by name
 * (Polish collation, so "Łódź" sorts after "Lublin", not at the end).
 *
 * @param items The workspaces or organizations as loaded (may hold duplicates or nulls).
 * @param currentId The id of the one the user is in now.
 */
export function switcherChoices(
	items: ReadonlyArray<{ id?: string | null; name?: string | null; imageUrl?: string | null } | null | undefined>,
	currentId: string | null | undefined
): SwitcherChoice[] {
	const seen = new Set<string>();
	const rows: SwitcherChoice[] = [];
	for (const item of items || []) {
		const id = item?.id;
		if (!id || seen.has(id)) {
			continue;
		}
		seen.add(id);
		const name = (item.name || '').trim() || id;
		rows.push({
			id,
			name,
			initials: initialsOf(name),
			current: !!currentId && id === currentId,
			...(isRealLogo(item.imageUrl) ? { imageUrl: item.imageUrl } : {})
		});
	}
	return rows.sort((a, b) => Number(b.current) - Number(a.current) || a.name.localeCompare(b.name, 'pl'));
}

/**
 * What the sidebar block says: the organization on the first line (that is what the data on every page
 * belongs to) and the workspace under it. With one name for both ("MapMaker" / "MapMaker") the second
 * line just says it is the workspace, without repeating the name.
 */
export function switcherLabel(
	organizationName: string | null | undefined,
	tenantName: string | null | undefined
): { title: string; workspace: string | null } {
	const org = (organizationName || '').trim();
	const tenant = (tenantName || '').trim();
	if (!org) {
		return { title: tenant, workspace: null };
	}
	return { title: org, workspace: tenant && tenant !== org ? tenant : null };
}
