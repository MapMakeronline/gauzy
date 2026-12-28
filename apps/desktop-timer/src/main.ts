import { HTTP_INTERCEPTORS, provideHttpClient, withInterceptorsFromDi, withXhr } from '@angular/common/http';
import {
	enableProdMode,
	importProvidersFrom,
	inject,
	provideAppInitializer,
	provideZoneChangeDetection
} from '@angular/core';
import { bootstrapApplication, BrowserModule } from '@angular/platform-browser';
import { provideAnimations } from '@angular/platform-browser/animations';
import { Router } from '@angular/router';
import { akitaConfig, enableAkitaProdMode, persistState } from '@datorama/akita';
import {
	ActivityWatchInterceptor,
	APIInterceptor,
	AuthService,
	AuthStrategy,
	DEFAULT_TIMEOUT,
	ElectronService,
	GAUZY_ENV,
	GauzyStorageService,
	LanguageInterceptor,
	LanguageModule,
	LoggerService,
	NgxDesktopThemeModule,
	OrganizationInterceptor,
	provideGlobalErrorHandler,
	providePluginInitializers,
	providePluginsEffects,
	RefreshTokenInterceptor,
	ServerConnectionService,
	ServerErrorInterceptor,
	stateWithoutError,
	Store,
	TenantInterceptor,
	TimeoutInterceptor,
	TokenInterceptor,
	DayMonthYearDateService
} from '@gauzy/desktop-ui-lib';
import { environment as gauzyEnvironment } from '@gauzy/ui-config';
import { provideI18n } from '@gauzy/ui-core/i18n';
import { TablerIconsModule } from '@gauzy/ui-core/icons';
import {
	NbDateService,
	NbDatepickerModule,
	NbDialogModule,
	NbDialogService,
	NbIconLibraries,
	NbMenuModule,
	NbSidebarModule,
	NbThemeModule,
	NbToastrModule
} from '@nebular/theme';
import { provideEffectsManager } from '@ngneat/effects-ng';
import * as Sentry from '@sentry/angular';
import { AppRoutingModule } from './app/app-routing.module';
import { AppComponent } from './app/app.component';
import { AppService } from './app/app.service';
import { initializeSentry } from './app/sentry';
import { environment } from './environments/environment';

if (environment.production) {
	enableProdMode();
	enableAkitaProdMode();
}

if (environment.SENTRY_DSN) {
	if (environment.SENTRY_DSN === 'DOCKER_SENTRY_DSN') {
		console.warn('You are running inside Docker but does not have SENTRY_DSN env set');
	} else {
		console.log('Enabling Sentry');
		initializeSentry();
	}
}

// GARD: before any store exists. A store keeps the initial state it can be reset to only when this is already set
// while it is built; set in an app initializer, a store injected by an earlier initializer was reset to `{}` on
// sign-out instead of to its initial state.
akitaConfig({
	resettable: true
});

bootstrapApplication(AppComponent, {
	providers: [
		provideEffectsManager(),
		providePluginsEffects(),
		providePluginInitializers(),
		provideZoneChangeDetection(),
		importProvidersFrom(
			BrowserModule,
			AppRoutingModule,
			NgxDesktopThemeModule, // Required for custom Gauzy themes and theme initializer
			NbDialogModule.forRoot(),
			NbToastrModule.forRoot(),
			NbThemeModule,
			NbSidebarModule.forRoot(), // Provides NbSidebarService
			NbMenuModule.forRoot(), // Provides NbMenuService
			TablerIconsModule,
			LanguageModule.forRoot(),
			NbDatepickerModule.forRoot()
		),
		provideI18n({ extend: true }),
		// GARD: date fields write 15.12.2026, not "Dec 15, 2026" (after NbDatepickerModule.forRoot(), which it replaces).
		{ provide: NbDateService, useClass: DayMonthYearDateService },
		AppService,
		NbDialogService,
		AuthStrategy,
		AuthService,
		ServerConnectionService,
		ElectronService,
		LoggerService,
		Store,
		provideAppInitializer(() => {
			const storage = inject(GauzyStorageService);
			persistState({
				key: '_gauzyStore',
				enableInNonBrowser: true,
				storage,
				// GARD: the timer's run state ("started", "restarting", dialog open) is not kept between launches.
				// After a crash, a kill or a power cut the next launch found "started" on disk: the fields were
				// locked with "stop the timer before changing the task" although no timer ran.
				include: [(storeName: string) => storeName !== '_timeTracker'],
				// GARD: a failed response kept in a store cannot be saved and stopped every save after it.
				preStorageUpdate: stateWithoutError
			});
		}),
		{
			provide: HTTP_INTERCEPTORS,
			useClass: TokenInterceptor,
			multi: true
		},
		{
			provide: HTTP_INTERCEPTORS,
			useClass: TenantInterceptor,
			multi: true
		},
		{
			provide: HTTP_INTERCEPTORS,
			useClass: ActivityWatchInterceptor,
			multi: true
		},
		{
			provide: HTTP_INTERCEPTORS,
			useClass: OrganizationInterceptor,
			multi: true
		},
		{
			provide: HTTP_INTERCEPTORS,
			useClass: APIInterceptor,
			multi: true
		},
		{
			provide: HTTP_INTERCEPTORS,
			useClass: LanguageInterceptor,
			multi: true
		},
		{
			provide: HTTP_INTERCEPTORS,
			useClass: TimeoutInterceptor,
			multi: true
		},
		{
			provide: HTTP_INTERCEPTORS,
			useClass: RefreshTokenInterceptor,
			multi: true
		},
		{
			provide: HTTP_INTERCEPTORS,
			useClass: ServerErrorInterceptor,
			multi: true
		},
		provideGlobalErrorHandler(Sentry.createErrorHandler({ showDialog: true, logErrors: false })),
		{
			provide: Sentry.TraceService,
			deps: [Router]
		},
		provideAppInitializer(() => {
			const initializerFn = ((trace: Sentry.TraceService) => () => {})(inject(Sentry.TraceService));
			return initializerFn();
		}),
		// Register icon packs for Nebular
		provideAppInitializer(() => {
			const iconLibraries = inject(NbIconLibraries);

			iconLibraries.registerFontPack('font-awesome', {
				packClass: 'fas',
				iconClassPrefix: 'fa'
			});

			iconLibraries.setDefaultPack('eva');
		}),
		{ provide: DEFAULT_TIMEOUT, useValue: 80000 },
		{
			provide: GAUZY_ENV,
			useValue: {
				...gauzyEnvironment,
				...environment
			}
		},
		provideHttpClient(withXhr(), withInterceptorsFromDi()),
		provideAnimations()
	]
})
	.then(() => console.log(`Bootstrap Success!`))
	.catch((error) => console.error(error));
