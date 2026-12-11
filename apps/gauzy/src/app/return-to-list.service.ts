import { Injectable, NgZone, inject } from '@angular/core';
import { Location } from '@angular/common';
import { NavigationEnd, NavigationStart, Router } from '@angular/router';
import { filter } from 'rxjs/operators';

/** How long a page may take to grow tall enough for the place it is returned to. */
const RESTORE_FOR_MS = 6000;
const RESTORE_EVERY_MS = 100;
/** How many pages' places are kept. */
const KEPT = 30;
const STORAGE_KEY = 'gauzy.scroll-places';

/**
 * Returning to a list where one left it. It remembers where each page was scrolled to when one left it, and the page
 * one came from; going back (the browser's Back, or a page returning after its task is deleted) scrolls the list to
 * the same place once it has loaded enough rows to reach it.
 */
@Injectable({ providedIn: 'root' })
export class ReturnToListService {
	private readonly router = inject(Router);
	private readonly location = inject(Location);
	private readonly zone = inject(NgZone);

	private current: string | null = null;
	/** The in-app address shown before the current one, or null on the first page. */
	previousUrl: string | null = null;
	private places = new Map<string, number>(readPlaces());
	private restoring: ReturnType<typeof setInterval> | null = null;

	constructor() {
		// A router without events (a test's stand-in) leaves nothing to follow: returning falls back to the given page.
		const events = this.router.events;
		if (!events) return;
		events
			.pipe(filter((event) => event instanceof NavigationStart || event instanceof NavigationEnd))
			.subscribe((event) => {
				if (event instanceof NavigationStart) {
					this.stopRestoring();
					if (this.current) this.remember(this.current, window.scrollY);
					return;
				}
				const end = event as NavigationEnd;
				if (end.urlAfterRedirects === this.current) return;
				this.previousUrl = this.current;
				this.current = end.urlAfterRedirects;
				if (this.pendingReturn || this.lastTrigger === 'popstate') this.restore(this.current);
				this.pendingReturn = false;
			});
		events
			.pipe(filter((event): event is NavigationStart => event instanceof NavigationStart))
			.subscribe((event) => (this.lastTrigger = event.navigationTrigger));
	}

	private lastTrigger: string | undefined;
	private pendingReturn = false;

	/**
	 * Goes back to the page one came from, at the place one left it, when one came from another page of the app than
	 * `unless` matches; else to `fallback`.
	 */
	async returnBack(fallback: string, unless?: (url: string) => boolean): Promise<void> {
		const previous = this.previousUrl;
		if (previous && !(unless && unless(previous))) {
			this.pendingReturn = true;
			this.location.back();
			return;
		}
		await this.router.navigateByUrl(fallback);
	}

	private remember(url: string, y: number): void {
		this.places.delete(url);
		this.places.set(url, Math.max(0, Math.round(y)));
		while (this.places.size > KEPT) this.places.delete(this.places.keys().next().value);
		try {
			sessionStorage.setItem(STORAGE_KEY, JSON.stringify([...this.places]));
		} catch {
			// Storage full or off: the place is still kept for this tab.
		}
	}

	/** Scrolls to the remembered place, as soon as the page is tall enough; a person's own scrolling stops it. */
	private restore(url: string): void {
		const target = this.places.get(url);
		if (!target) return;
		const started = Date.now();
		const stopOnUser = () => this.stopRestoring();
		this.zone.runOutsideAngular(() => {
			window.addEventListener('wheel', stopOnUser, { once: true, passive: true });
			window.addEventListener('touchstart', stopOnUser, { once: true, passive: true });
			window.addEventListener('keydown', stopOnUser, { once: true });
			this.restoring = setInterval(() => {
				const reachable = document.documentElement.scrollHeight - window.innerHeight;
				if (reachable >= target) {
					window.scrollTo(0, target);
					if (Math.abs(window.scrollY - target) < 2) this.stopRestoring();
				} else if (Date.now() - started > RESTORE_FOR_MS) {
					window.scrollTo(0, reachable);
					this.stopRestoring();
				}
			}, RESTORE_EVERY_MS);
		});
	}

	private stopRestoring(): void {
		if (this.restoring !== null) clearInterval(this.restoring);
		this.restoring = null;
	}
}

function readPlaces(): [string, number][] {
	try {
		const parsed = JSON.parse(sessionStorage.getItem(STORAGE_KEY) || '[]');
		return Array.isArray(parsed) ? parsed.filter((e) => Array.isArray(e) && typeof e[1] === 'number') : [];
	} catch {
		return [];
	}
}
