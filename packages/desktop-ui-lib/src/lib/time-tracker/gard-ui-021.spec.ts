/**
 * GARD 0.2.1: what the employee reads and can click. The texts live in the translation files and the lists in
 * the templates, so these checks read the files themselves.
 */
import { readFileSync } from 'fs';
import { join } from 'path';

const lib = join(__dirname, '..');
const i18n = join(__dirname, '../../../../ui-core/i18n/assets/i18n');
const text = (file: string) => readFileSync(join(lib, file), 'utf8');
const language = (name: string) => JSON.parse(readFileSync(join(i18n, `${name}.json`), 'utf8'));
const at = (translations: any, key: string) => key.split('.').reduce((node, part) => node?.[part], translations);

describe('GARD 0.2.1: nothing is created from the search box of a list', () => {
	it.each(['task', 'project', 'client'])('the %s list has no "Add ..." entry', (name) => {
		const template = text(`shared/features/${name}-selector/${name}-selector.component.html`);
		expect(template).not.toMatch(/\[?canAddTag\]?=/);
		expect(template).not.toMatch(/\[addTag\]=/);
		expect(template).not.toMatch(/addTagText=/);
	});
});

describe('GARD 0.2.1: the main window', () => {
	const main = text('time-tracker/time-tracker.component.html');
	const form = text('shared/features/time-tracker-form/time-tracker-form.component.html');

	it('has no ActivityWatch switch', () => {
		expect(main).not.toContain('gauzy-activity-watch');
	});

	it('"Change task" is the button of the task table: nbButton, small, basic, with the edit icon', () => {
		const button = /<button[^>]*>\s*<nb-icon icon="edit-outline"><\/nb-icon>\{\{ 'TIMER_TRACKER\.CHANGE_TASK' \| translate \}\}/.exec(
			form
		)?.[0];
		expect(button).toBeDefined();
		expect(button).toContain('nbButton');
		expect(button).toContain('size="small"');
		expect(button).toContain('status="basic"');
		expect(button).toContain('(click)="onChange($event)"');
		// the same pattern as "Edit" in the task table
		const edit = text('time-tracker/task-table/action-button/action-button.component.html');
		expect(edit).toMatch(/size="small" status="basic"[^>]*nbButton>\s*<nb-icon icon="edit-outline">/);
	});

	it('the bin of the last screenshot names its buttons and says that working time goes too', () => {
		const component = text('time-tracker/time-tracker.component.ts');
		expect(component).toMatch(/deleteLog: \{[^}]*yes: 'TIMER_TRACKER\.DIALOG\.REMOVE_SCREENSHOT_CONFIRM'[^}]*no: 'BUTTONS\.CANCEL'/);
		expect(main).toContain("data?.yes || 'BUTTONS.YES'");
		expect(main).toContain("data?.no || 'BUTTONS.NO'");
		expect(at(language('pl'), 'TIMER_TRACKER.DIALOG.REMOVE_SCREENSHOT')).toMatch(/10 minut/);
		expect(at(language('en'), 'TIMER_TRACKER.DIALOG.REMOVE_SCREENSHOT')).toMatch(/10 minutes/);
	});
});

describe('GARD 0.2.1: the texts', () => {
	const pl = language('pl');
	const en = language('en');
	const used = [
		'TIMER_TRACKER.CHANGE_TASK',
		'TIMER_TRACKER.NO_RESULTS',
		'TIMER_TRACKER.ALL_SYNCED',
		'TIMER_TRACKER.STOP_TIMER_CHANGE_ORGANIZATION',
		'TIMER_TRACKER.STOP_TIMER_CHANGE_AW',
		'TIMER_TRACKER.NO_SESSIONS',
		'TIMER_TRACKER.SCREEN_CAPTURE',
		'TIMER_TRACKER.TOASTR.WAIT_STOPPING',
		'TIMER_TRACKER.TOASTR.WAIT_STARTING',
		'TIMER_TRACKER.TOASTR.VALIDATION_FAILED',
		'TIMER_TRACKER.DIALOG.REMOVE_SCREENSHOT_CONFIRM',
		'LOGIN_PAGE.ERROR_TITLE',
		'LOGIN_PAGE.SUCCESS_TITLE',
		'PAGINATION.FIRST',
		'PAGINATION.PREV',
		'PAGINATION.NEXT',
		'PAGINATION.LAST',
		'PAGINATION.RANGE'
	];

	it.each(used)('%s is in English (the fallback) and in Polish', (key) => {
		expect(typeof at(en, key)).toBe('string');
		expect(typeof at(pl, key)).toBe('string');
		expect(at(pl, key)).not.toBe(at(en, key));
	});

	it('the timer is called "licznik" in Polish, by one word', () => {
		const strings: string[] = [];
		const collect = (node: any) =>
			typeof node === 'string' ? strings.push(node) : Object.values(node ?? {}).forEach(collect);
		collect(pl.TIMER_TRACKER.MENU);
		collect(pl.TIMER_TRACKER.DIALOG);
		collect(pl.TIMER_TRACKER.TOASTR);
		Object.values(pl.TIMER_TRACKER)
			.filter((value) => typeof value === 'string')
			.forEach(collect);
		const odd = strings.filter((value) => /śledzik|czasomierz|stoper|\btimer(a|em|ze)?\b/i.test(value.replace(/Timer GARD|Gauzy Desktop Timer/g, ''))
		);
		expect(odd).toEqual([]);
	});

	it('the texts of the report are fixed', () => {
		expect(at(pl, 'TIMER_TRACKER.MENU.OPEN_TIMER')).not.toMatch(/śledzik/);
		expect(at(pl, 'MENU.ABOUT')).toBe('O programie');
		expect(at(pl, 'SM_TABLE.NO_DATA.TASK')).toBe('Brak zadań');
		expect(at(pl, 'PAGINATION.RANGE')).not.toMatch(/\bof\b|Przedmioty/);
	});

	it('no English text is written into the templates of the main window any more', () => {
		expect(text('time-tracker/organization-selector/organization-selector.component.html')).not.toContain('Please stop');
		expect(text('time-tracker/timer-tracker-change-dialog/timer-tracker-change-dialog.component.html')).not.toContain(
			"'Update'"
		);
		expect(text('time-tracker/pagination/pagination.component.html')).not.toMatch(/ of \{\{/);
		expect(text('time-tracker/time-tracker.component.ts')).not.toMatch(/'Validation failed'|'Please wait/);
	});
});

describe('GARD 0.2.2: after the decisions of 14.12', () => {
	it('the "Change task" dialog has no note ("Opis") field, and never requires a note', () => {
		const dialog = 'time-tracker/timer-tracker-change-dialog/timer-tracker-change-dialog.component';
		expect(text(`${dialog}.html`)).not.toContain('gauzy-note');
		expect(text(`${dialog}.html`)).not.toContain('formControlName="note"');
		expect(text(`${dialog}.ts`)).toContain('note: new FormControl(null)');
	});

	it('the due date of "Add task" is written as 15.12.2026 by the date service of the timer app', () => {
		// a `format` on the picker makes Nebular throw with its native date service, and the field stays empty
		expect(text('tasks/tasks.component.html')).toContain('<nb-datepicker #taskDueDatePicker></nb-datepicker>');
		const app = readFileSync(join(lib, '../../../../apps/desktop-timer/src/main.ts'), 'utf8');
		expect(app).toContain('{ provide: NbDateService, useClass: DayMonthYearDateService }');
		expect(app.indexOf('useClass: DayMonthYearDateService')).toBeGreaterThan(app.indexOf('NbDatepickerModule.forRoot()'));
	});

	it('the title of a question on a coloured header takes the colour of the header text', () => {
		expect(text('dialogs/alert/alert.component.scss')).toMatch(
			/nb-card\[class\*='status-'\]:not\(\.status-basic\) nb-card-header \{\s*\.title,\s*\.cancel i \{\s*color: inherit;/
		);
	});
});
