import { createHmac } from 'node:crypto';
import { ID, IPhoneNotificationSetup } from '@gauzy/contracts';

/**
 * Phone notifications through ntfy (https://ntfy.sh), self-hosted. Configured by environment:
 * - `GAUZY_NTFY_URL`: where the API publishes, e.g. `http://ntfy` inside the Docker network;
 * - `GAUZY_NTFY_PUBLIC_URL`: the address phones subscribe to (defaults to `GAUZY_NTFY_URL`);
 * - `GAUZY_NTFY_TOKEN`: the access token of the ntfy user allowed to write the `gauzy-*` topics (optional);
 * - `GAUZY_NTFY_TOPIC_SECRET`: makes each employee's topic name unguessable (required: no secret, no phone channel).
 */
export interface INtfyConfig {
	url: string;
	publicUrl: string;
	token?: string;
	secret: string;
}

/** The ntfy settings, or `null` when phone notifications are not set up. */
export function ntfyConfig(env: Record<string, string | undefined> = process.env): INtfyConfig | null {
	const url = env['GAUZY_NTFY_URL']?.trim().replace(/\/+$/, '');
	const secret = env['GAUZY_NTFY_TOPIC_SECRET']?.trim();
	if (!url || !secret) return null;
	return {
		url,
		publicUrl: (env['GAUZY_NTFY_PUBLIC_URL']?.trim() || url).replace(/\/+$/, ''),
		token: env['GAUZY_NTFY_TOKEN']?.trim() || undefined,
		secret
	};
}

/** An employee's own topic: the same every time, and not guessable without the secret. */
export function employeeTopic(secret: string, tenantId: ID, employeeId: ID): string {
	const digest = createHmac('sha256', secret).update(`${tenantId}:${employeeId}`).digest('hex');
	return `gauzy-${digest.slice(0, 24)}`;
}

/** What the signed-in employee needs to subscribe on their phone. */
export function phoneSetup(config: INtfyConfig | null, tenantId: ID, employeeId: ID | null): IPhoneNotificationSetup {
	if (!config || !employeeId) return { enabled: false };
	const topic = employeeTopic(config.secret, tenantId, employeeId);
	return { enabled: true, server: config.publicUrl, topic, subscribeUrl: `${config.publicUrl}/${topic}` };
}

/** One phone notification. */
export interface INtfyMessage {
	title: string;
	message: string;
	/** Opened when the notification is tapped. */
	click?: string;
	tags?: string[];
}

/**
 * Publishes to one topic, as JSON (so Polish letters travel as they are). A failure is the caller's to log: a phone
 * that misses a notification still has it in the Gauzy inbox.
 */
export async function publishToNtfy(
	config: INtfyConfig,
	topic: string,
	message: INtfyMessage,
	fetchImpl: typeof fetch = fetch
): Promise<void> {
	const response = await fetchImpl(config.url, {
		method: 'POST',
		headers: {
			'Content-Type': 'application/json',
			...(config.token ? { Authorization: `Bearer ${config.token}` } : {})
		},
		body: JSON.stringify({ topic, ...message }),
		signal: AbortSignal.timeout(10_000)
	});
	if (!response.ok) throw new Error(`ntfy answered ${response.status}`);
}
