import { TestBed } from '@angular/core/testing';
import { LanguagesEnum } from '@gauzy/contracts';
import {
	NbLayoutDirection,
	NbLayoutDirectionService,
	NbOverlayContainerAdapter,
	NbOverlayModule,
	NbOverlayService,
	NbThemeModule
} from '@nebular/theme';
import { TranslateService } from '@ngx-translate/core';
import { config } from 'rxjs';
import { ElectronService } from '../electron/services';
import { LanguageSelectorService } from './language-selector.service';

describe('LanguageSelectorService', () => {
	const translate = { use: jest.fn() } as unknown as TranslateService;
	const unhandled = jest.fn();
	let service: LanguageSelectorService;
	let direction: NbLayoutDirectionService;

	beforeEach(() => {
		jest.clearAllMocks();
		config.onUnhandledError = unhandled;
		TestBed.configureTestingModule({
			imports: [NbThemeModule.forRoot(), NbOverlayModule.forRoot()],
			providers: [{ provide: ElectronService, useValue: { remote: { app: { getLocale: () => 'en' } } } }]
		});
		service = TestBed.inject(LanguageSelectorService);
		direction = TestBed.inject(NbLayoutDirectionService);
	});

	afterEach(() => {
		config.onUnhandledError = null;
	});

	it('sets the language after a message was closed, without an error', async () => {
		TestBed.inject(NbOverlayContainerAdapter).setContainer(document.body);
		const overlay = TestBed.inject(NbOverlayService).create({});
		overlay.dispose();

		service.setLanguage(LanguagesEnum.POLISH, translate);
		await new Promise((resolve) => setTimeout(resolve));

		expect(unhandled).not.toHaveBeenCalled();
		expect(translate.use).toHaveBeenCalledWith(LanguagesEnum.POLISH);
	});

	it('still changes the direction for a right-to-left language and back', () => {
		service.setLanguage(LanguagesEnum.HEBREW, translate);
		expect(direction.getDirection()).toBe(NbLayoutDirection.RTL);

		service.setLanguage(LanguagesEnum.POLISH, translate);
		expect(direction.getDirection()).toBe(NbLayoutDirection.LTR);
	});
});
