import { REDACTED, redactSecrets } from './redact';

/** A text shaped like a JWT (three base64url parts); not a real token. */
const JWT_LIKE = ['eyJhbGciOiJub25lIn0', 'eyJzdWIiOiJ0ZXN0In0', 'c2lnbmF0dXJl'].join('.');

describe('redactSecrets (GARD: no token in the logs)', () => {
	it('hides the fields that sign a user in, at any depth, and leaves the rest', () => {
		const packet = {
			token: JWT_LIKE,
			refresh_token: 'abc',
			projectId: 'p1',
			auth: { accessToken: 'x', userId: 'u1', password: 'p' },
			headers: [{ Authorization: 'Bearer abcdefgh12345' }]
		};

		expect(redactSecrets(packet)).toEqual({
			token: REDACTED,
			refresh_token: REDACTED,
			projectId: 'p1',
			auth: { accessToken: REDACTED, userId: 'u1', password: REDACTED },
			headers: [{ Authorization: REDACTED }]
		});
	});

	it('never changes the value it was given: the program still needs the token', () => {
		const packet = { token: JWT_LIKE, nested: { token: 't' } };
		redactSecrets(packet);
		expect(packet).toEqual({ token: JWT_LIKE, nested: { token: 't' } });
	});

	it('hides secrets inside texts: a Bearer header, a JSON pair, anything shaped like a JWT', () => {
		expect(redactSecrets(`Authorization: Bearer ${JWT_LIKE}`)).toBe(`Authorization: Bearer ${REDACTED}`);
		expect(redactSecrets(`result, {"id":7,"token":"abc\\"def","note":"x"}`)).toBe(
			`result, {"id":7,"token":"${REDACTED}","note":"x"}`
		);
		expect(redactSecrets(`saved ${JWT_LIKE} to disk`)).toBe(`saved ${REDACTED} to disk`);
		expect(redactSecrets('Timer started')).toBe('Timer started');
	});

	it('keeps empty secrets empty (an empty token tells support that nobody is signed in)', () => {
		expect(redactSecrets({ token: null, password: '' })).toEqual({ token: null, password: '' });
	});

	it('leaves images, dates and numbers as they are, and survives circular data', () => {
		const image = Buffer.from('png');
		const date = new Date(0);
		const circular: any = { name: 'a', token: 't' };
		circular.self = circular;

		const result: any = redactSecrets({ image, date, count: 3, circular });

		expect(result.image).toBe(image);
		expect(result.date).toBe(date);
		expect(result.count).toBe(3);
		expect(result.circular.token).toBe(REDACTED);
		expect(result.circular.self).toBe('{...}');
	});

	it('hides a token in the message of an error', () => {
		const error = redactSecrets(new Error(`401 for Bearer ${JWT_LIKE}`));
		expect(error.message).toBe(`401 for Bearer ${REDACTED}`);
	});
});
