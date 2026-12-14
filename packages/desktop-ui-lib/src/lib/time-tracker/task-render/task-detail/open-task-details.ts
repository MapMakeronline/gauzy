/**
 * GARD: the task detail windows now open, so that the task table can close them.
 *
 * A click on the name of a task opens its details and, being a click on the row too, the question "start / switch?".
 * After "Switch" the question closed and the details stayed over the timer, to be closed separately.
 */
interface ClosableDialog {
	close(): void;
	onClose: { subscribe(observer: { complete: () => void }): unknown };
}

const openDetails = new Set<ClosableDialog>();

/** Remember a detail window until it closes. */
export function trackTaskDetail<T extends ClosableDialog>(dialog: T): T {
	openDetails.add(dialog);
	dialog.onClose.subscribe({ complete: () => openDetails.delete(dialog) });
	return dialog;
}

/** Close every detail window still open. */
export function closeTaskDetails(): void {
	for (const dialog of [...openDetails]) {
		openDetails.delete(dialog);
		try {
			dialog.close();
		} catch (error) {
			console.error('[TaskDetail] Could not close the task details:', error);
		}
	}
}
