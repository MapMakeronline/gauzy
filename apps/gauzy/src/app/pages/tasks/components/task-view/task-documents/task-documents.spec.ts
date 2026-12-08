import { isWebLink } from './task-documents.component';

describe('task documents', () => {
	it('takes only web links', () => {
		expect(isWebLink('https://chmura.biurogard.com/f/1')).toBe(true);
		expect(isWebLink(' http://intranet/a.pdf ')).toBe(true);
		expect(isWebLink('javascript:alert(1)')).toBe(false);
		expect(isWebLink('plik.docx')).toBe(false);
	});
});
