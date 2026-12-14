import { externalWebUrl } from './external-url';

describe('externalWebUrl (GARD: open_browser opens web pages only)', () => {
	it.each(['https://example.com/#/pages/dashboard', 'http://localhost:4200/x?y=1', ' https://github.com/a/b '])(
		'opens %s',
		(url) => {
			expect(externalWebUrl(url)).toBe(new URL(url.trim()).toString());
		}
	);

	it.each([
		'file:///C:/some/folder/program.exe',
		'C:\\some\\folder\\program.exe',
		'\\\\server\\share\\run.bat',
		'some-windows-scheme:/id Something',
		'search:query=x',
		'javascript:void(0)',
		'data:text/html,hello',
		'mailto:someone@example.com',
		'smb://server/share',
		'https://user:secret@example.com/',
		'https://',
		'not a url',
		'',
		'   '
	])('refuses %s', (url) => {
		expect(externalWebUrl(url)).toBeNull();
	});

	it('refuses anything that is not a text, and very long addresses', () => {
		expect(externalWebUrl(undefined)).toBeNull();
		expect(externalWebUrl(null)).toBeNull();
		expect(externalWebUrl({ url: 'https://example.com' })).toBeNull();
		expect(externalWebUrl(`https://example.com/${'a'.repeat(5000)}`)).toBeNull();
	});
});
