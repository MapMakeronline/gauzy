import { readFileSync } from 'fs';
import { join } from 'path';

/**
 * GARD: the page of the sessions is shown inside the layout of the timer window. Nebular keeps one overlay container
 * for the window, set by the last <nb-layout> created and cleared when it is destroyed: with a layout of its own,
 * this page left every dialog and list of the window with "Layout not found" once it was left.
 */
describe('TimerSessionComponent', () => {
	const read = (extension: string) => readFileSync(join(__dirname, `timer-session.component.${extension}`), 'utf8');

	it('has no Nebular layout of its own', () => {
		expect(read('html').replace(/<!--[\s\S]*?-->/g, '')).not.toMatch(/<nb-layout\b/);
		expect(read('ts')).not.toContain('NbLayoutModule');
	});
});
