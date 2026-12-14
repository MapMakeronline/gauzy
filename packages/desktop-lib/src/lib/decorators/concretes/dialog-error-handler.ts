import { BrowserWindow } from 'electron';
import { TranslateService } from '../../translation';
import { DesktopDialog } from '../../desktop-dialog';
import { IDesktopDialog } from '../../interfaces';
import { BaseDesktopDialogDecorator } from '../abstracts/base-desktop-dialog-decorator';

export class DialogErrorHandler
	extends BaseDesktopDialogDecorator
	implements IDesktopDialog {
	/**
	 * @param message The error.
	 * @param window The window the dialog belongs to.
	 * @param options `report: false` leaves the "Report" button out (the buttons are then Ignore, Exit): for an
	 * app whose repository takes no issues, or must not get stack traces with the paths and the Windows user name
	 * of an employee on a public page (GARD).
	 */
	constructor(message: string, window?: BrowserWindow, options: { report?: boolean } = {}) {
		super(
			new DesktopDialog(
				TranslateService.instant('TIMER_TRACKER.DIALOG.ERROR_HANDLER'),
				TranslateService.instant('TIMER_TRACKER.DIALOG.ERROR_OCCURRED'),
				window || BrowserWindow.getFocusedWindow()
			)
		);
		this.options = {
			...this.options,
			buttons: [
				TranslateService.instant('BUTTONS.IGNORE'),
				...(options.report === false ? [] : [TranslateService.instant('BUTTONS.REPORT')]),
				TranslateService.instant('BUTTONS.EXIT'),
			],
			detail: message,
			type: 'error',
			defaultId: options.report === false ? 0 : 1,
		};
	}
}
