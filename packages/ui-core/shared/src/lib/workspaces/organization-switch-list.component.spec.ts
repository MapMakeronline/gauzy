import { ChangeDetectorRef, DestroyRef } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { BehaviorSubject } from 'rxjs';
import { PermissionsEnum } from '@gauzy/contracts';
import {
	NavigationService,
	OrganizationContextService,
	Store,
	UsersOrganizationsService
} from '@gauzy/ui-core/core';
import { OrganizationSwitchListComponent } from './organization-switch-list.component';

/** [GARD] The organization list inside the top-left switcher (moved from the header's top-right avatar). */
describe('OrganizationSwitchListComponent', () => {
	const MAPMAKER = { id: 'o-mm', name: 'MapMaker' };
	const TEST = { id: 'o-test', name: 'GARD - test przelacznika' };

	function setup(opts: { canSwitch?: boolean; items?: any[]; fail?: boolean; switchOk?: boolean } = {}) {
		const selected$ = new BehaviorSubject<any>(MAPMAKER);
		const user$ = new BehaviorSubject<any>({ id: 'u1', tenantId: 't1' });
		const store = {
			selectedOrganization$: selected$,
			get selectedOrganization() {
				return selected$.value;
			},
			user$,
			hasPermission: jest.fn((p: string) => (p === PermissionsEnum.CHANGE_SELECTED_ORGANIZATION ? opts.canSwitch !== false : false))
		};
		const uos = {
			getAll: jest.fn(() =>
				opts.fail
					? Promise.reject(new Error('500'))
					: Promise.resolve({ items: (opts.items ?? [MAPMAKER, TEST, MAPMAKER]).map((organization) => ({ organization })) })
			)
		};
		const ctx = { switchOrganization: jest.fn(async () => opts.switchOk !== false) };
		const nav = { updateQueryParams: jest.fn(async () => undefined) };
		TestBed.configureTestingModule({
			providers: [
				{ provide: Store, useValue: store },
				{ provide: UsersOrganizationsService, useValue: uos },
				{ provide: OrganizationContextService, useValue: ctx },
				{ provide: NavigationService, useValue: nav },
				{ provide: ChangeDetectorRef, useValue: { markForCheck: jest.fn() } },
				{ provide: DestroyRef, useValue: { onDestroy: jest.fn(() => () => undefined) } }
			]
		});
		const component = TestBed.runInInjectionContext(() => new OrganizationSwitchListComponent());
		return { component, store, uos, ctx, nav, selected$, user$ };
	}

	const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

	afterEach(() => TestBed.resetTestingModule());

	it('loads the organizations of the current user and tenant, unique, current first', async () => {
		const { component, uos } = setup();
		component.ngOnInit();
		await flush();
		expect(uos.getAll).toHaveBeenCalledWith(['organization'], { userId: 'u1', tenantId: 't1' });
		expect(component.loading).toBe(false);
		expect(component.choices.map((c) => [c.name, c.current])).toEqual([
			['MapMaker', true],
			['GARD - test przelacznika', false]
		]);
	});

	it('follows the selected organization in the store', async () => {
		const { component, selected$ } = setup();
		component.ngOnInit();
		await flush();
		selected$.next(TEST);
		expect(component.choices[0]).toMatchObject({ id: 'o-test', current: true });
	});

	it('switches through OrganizationContextService, puts organizationId in the address and tells the panel', async () => {
		const { component, ctx, nav } = setup();
		const switched = jest.fn();
		component.switched.subscribe(switched);
		component.ngOnInit();
		await flush();
		await component.select(component.choices.find((c) => c.id === 'o-test'));
		expect(ctx.switchOrganization).toHaveBeenCalledWith(TEST);
		expect(nav.updateQueryParams).toHaveBeenCalledWith({ organizationId: 'o-test' });
		expect(switched).toHaveBeenCalledWith(TEST);
		expect(component.switchingId).toBeNull();
	});

	it('does nothing for the current organization', async () => {
		const { component, ctx } = setup();
		component.ngOnInit();
		await flush();
		await component.select(component.choices[0]);
		expect(ctx.switchOrganization).not.toHaveBeenCalled();
	});

	it('keeps the address and the panel when the API refuses the switch', async () => {
		const { component, nav } = setup({ switchOk: false });
		const switched = jest.fn();
		component.switched.subscribe(switched);
		component.ngOnInit();
		await flush();
		await component.select(component.choices[1]);
		expect(nav.updateQueryParams).not.toHaveBeenCalled();
		expect(switched).not.toHaveBeenCalled();
	});

	it('is read-only without CHANGE_SELECTED_ORGANIZATION', async () => {
		const { component, ctx } = setup({ canSwitch: false });
		component.ngOnInit();
		await flush();
		expect(component.canSwitch).toBe(false);
		await component.select(component.choices[1]);
		expect(ctx.switchOrganization).not.toHaveBeenCalled();
	});

	it('still lists the current organization when the list request fails', async () => {
		const warn = jest.spyOn(console, 'warn').mockImplementation(() => undefined);
		const { component } = setup({ fail: true });
		component.ngOnInit();
		await flush();
		expect(component.failed).toBe(true);
		expect(component.choices.map((c) => c.name)).toEqual(['MapMaker']);
		warn.mockRestore();
	});

	it('reloads the list when the user moves to another workspace', async () => {
		const { component, uos, user$ } = setup();
		component.ngOnInit();
		await flush();
		user$.next({ id: 'u2', tenantId: 't2' });
		await flush();
		expect(uos.getAll).toHaveBeenLastCalledWith(['organization'], { userId: 'u2', tenantId: 't2' });
	});
});
