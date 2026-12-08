/** How the signed-in employee gets task-completion notifications on their phone (ntfy). */
export interface IPhoneNotificationSetup {
	/** Whether phone notifications are set up on this server. */
	enabled: boolean;
	/** The ntfy server the app subscribes to, e.g. `https://powiadomienia.example.com`. */
	server?: string;
	/** The employee's own topic: unguessable, one per employee. */
	topic?: string;
	/** Opened on the phone, it offers to subscribe in the ntfy app. */
	subscribeUrl?: string;
}
