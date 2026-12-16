import { AsyncPipe } from '@angular/common';
import {
	AfterViewInit,
	ChangeDetectorRef,
	Component,
	ElementRef,
	Inject,
	inject,
	NgZone,
	OnInit,
	TemplateRef,
	ViewChild,
	ChangeDetectionStrategy
} from '@angular/core';
import { DomSanitizer } from '@angular/platform-browser';
import { Router } from '@angular/router';
import {
	IOrganization,
	IOrganizationTeam,
	ITask,
	ITimeLog,
	ITimeSlot,
	ITimeSlotTimeLogs,
	ORGANIZATION_CONTACT_CREATE_PERMISSIONS,
	PermissionsEnum,
	TimerActionTypeEnum,
	TimerSyncStateEnum,
} from '@gauzy/contracts';
import { compressImage, distinctUntilChange } from '@gauzy/ui-core/common';
import {
	NbBadgeModule,
	NbButtonModule,
	NbCardModule,
	NbDialogRef,
	NbDialogService,
	NbIconLibraries,
	NbIconModule,
	NbLayoutModule,
	NbRouteTab,
	NbRouteTabsetModule,
	NbSpinnerModule,
	NbToastrService,
	NbToggleModule,
	NbTooltipModule
} from '@nebular/theme';
import { Actions } from '@ngneat/effects-ng';
import { UntilDestroy, untilDestroyed } from '@ngneat/until-destroy';
import { TranslatePipe, TranslateService } from '@ngx-translate/core';
import * as moment from 'moment';
import 'moment-duration-format';
import {
	asapScheduler,
	asyncScheduler,
	BehaviorSubject,
	concatMap,
	delay,
	exhaustMap,
	filter,
	from,
	lastValueFrom,
	mergeMap,
	Observable,
	of,
	Subject,
	Subscription,
	switchMap,
	tap,
	timer
} from 'rxjs';
import { AlwaysOnService, AlwaysOnStateEnum } from '../always-on/always-on.service';
import { AuthStrategy, SessionIdentityService, userMatchesToken } from '../auth';
import { BLOCK_DELAY, GAUZY_ENV } from '../constants';
import { ElectronService, LoggerService } from '../electron/services';
import { ScreenCaptureWebRTCService } from '../electron/services/electron/screen-capture.service';
import { ImageViewerService } from '../image-viewer/image-viewer.service';
import { ActivityWatchViewService } from '../integrations';
import { LanguageElectronService } from '../language/language-electron.service';
import {
	InterruptedSequenceQueue,
	IScreenshotQueue,
	ISequence,
	ScreenshotQueue,
	SequenceQueue,
	TimeSlotQueueService,
	ViewQueueStateUpdater
} from '../offline-sync';
import {
	ErrorHandlerService,
	NativeNotificationService,
	Store,
	TimeTrackerDateManager,
	TimeZoneManager,
	ToastrNotificationService,
	ZoneEnum,
	AuditLogService,
} from '../services';
import { PendingInstallationActions } from '../settings/plugins/component/+state/pending-installation.action';
import { ClientSelectorService } from '../shared/features/client-selector/+state/client-selector.service';
import { NoteService } from '../shared/features/note/+state/note.service';
import { ProjectSelectorService } from '../shared/features/project-selector/+state/project-selector.service';
import { TaskSelectorService } from '../shared/features/task-selector/+state/task-selector.service';
import { TeamSelectorService } from '../shared/features/team-selector/+state/team-selector.service';
import { TimeTrackerFormComponent } from '../shared/features/time-tracker-form/time-tracker-form.component';
import {
	ITimeTrackerFormState,
	TimeTrackerFormService
} from '../shared/features/time-tracker-form/time-tracker-form.service';
import { hasAllPermissions, hasAnyPermission } from '../shared/utils/permission.util';
import { SelectorValidator } from '../shared/utils/validation/selector.validator';
import { TimeTrackerQuery } from './+state/time-tracker.query';
import { IgnitionState, TimeTrackerStore } from './+state/time-tracker.store';
import { TimerStartRequestService } from './+state/timer-start-request.service';
import { SoundFilePlayer, TimerSoundService } from './sounds';
import { isTeamRequired, timerRequiredFields } from './timer-required-fields';
import { membershipOf } from './team-membership';
import { taskClockOffset, taskClockSeconds } from './task-clock';
import { OrganizationSelectorComponent } from './organization-selector/organization-selector.component';
import { OrganizationSwitchService } from './organization-selector/organization-switch.service';
import { HumanizePipe } from './pipes/humanize.pipe';
import { IRemoteTimer } from './time-tracker-status/interfaces';
import { TimeTrackerStatusComponent } from './time-tracker-status/time-tracker-status.component';
import { TimeTrackerStatusService } from './time-tracker-status/time-tracker-status.service';
import { IScreenshotUploadContext, TimeTrackerService } from './time-tracker.service';
import { TimerTrackerChangeDialogComponent } from './timer-tracker-change-dialog/timer-tracker-change-dialog.component';
import { ICapturedImage, withoutEmptyImages } from './capture-images';
import { ConnectivityNotifierService } from './connectivity';
import { SelectionPrefillService } from './selection-prefill';
import { WebPortalService } from './web-portal';
import { BREAK_TASK_TITLE, IBreakTask, pickBreakTask, recallBreakTask, rememberBreakTask } from './break-task';
import { withoutClosedTasks } from './open-tasks';

/** GARD: how long an update waits after it stopped the timer, so the last time slot and screenshot are sent. */
const INSTALL_AFTER_STOP_DELAY = 2500;

/**
 * GARD: a time log this computer started and that still runs on the server when the timer starts up (the timer was
 * restarted by an update, it crashed, Windows was shut down) is carried on when the timer was away no longer than
 * this. After a longer absence the log is closed at the last moment the timer was known to count.
 */
const OWN_RUN_TAKEOVER_LIMIT = 10 * 60 * 1000;
/** Where the run of this computer is noted (the id of its time log, and when the timer last counted). */
const OWN_RUN_KEY = 'gard.timer.ownRun';
/** How often, in seconds of the counter, that note is refreshed. */
const OWN_RUN_BEAT_SECONDS = 15;

interface IOwnRun {
	timeLogId: string;
	aliveAt: number;
}

enum TimerStartMode {
	MANUAL = 'manual',
	REMOTE = 'remote',
	STOP = 'stop'
}

interface IScreen {
	width: number;
	height: number;
}

interface IScreenshotRequest {
	screenSize: IScreen;
	activeWindow?: { id: string; index?: number | null } | null;
	/**
	 * Whether the screen may be captured, as the main process decided for this time slot: only when the organization and
	 * the employee both allow it (issue #9872). Anything but `true` takes no image.
	 */
	allowScreenshotCapture?: boolean;
}

type IScreenshotResult = ICapturedImage;

@UntilDestroy({ checkProperties: true })
@Component({
	selector: 'ngx-desktop-time-tracker',
	templateUrl: './time-tracker.component.html',
	styleUrls: ['./time-tracker.component.scss'],
	changeDetection: ChangeDetectionStrategy.Eager,
	imports: [
		NbLayoutModule,
		NbSpinnerModule,
		NbButtonModule,
		NbIconModule,
		NbCardModule,
		OrganizationSelectorComponent,
		NbTooltipModule,
		TimeTrackerStatusComponent,
		TimeTrackerFormComponent,
		NbToggleModule,
		NbRouteTabsetModule,
		NbBadgeModule,
		AsyncPipe,
		TranslatePipe,
		HumanizePipe
	]
})
export class TimeTrackerComponent implements OnInit, AfterViewInit {
	private _lastTotalWorkedToday$: BehaviorSubject<number> = new BehaviorSubject(0);
	private _lastTotalWorkedWeek$: BehaviorSubject<number> = new BehaviorSubject(0);
	private _permissions$: Subject<any> = new Subject();
	private _lastTime = 0;
	/**
	 * GARD: the big counter shows the time of the task that runs now. The seconds of the session (`timer_push`)
	 * at which the timer was last changed to another task: 0 until the first change.
	 */
	private _taskClockOffset = 0;
	private _isLockSyncProcess = false;
	private _isLockSyncScreenshotProcess = false;
	private _startMode = TimerStartMode.STOP;
	private _isSpecialLogout = false;
	private _isRestartAndUpdate = false;
	/** GARD: since when the timer counts the break it switched to by itself, `null` otherwise (see `onIdleBreak`). */
	private _breakSince: Date | null = null;
	/** GARD: the employee was away for long and has no task "Przerwa": said when they are back. */
	private _breakTaskMissing = false;
	/** GARD: a switch to the break is under way. */
	private _switchingToBreak = false;
	/** GARD: the next start mirrored from the server carries on a run of this computer (see `takeOverOwnRun`). */
	private _adoptOwnRun = false;
	/** GARD: an abandoned run of this computer is being closed on the server. */
	private _closingOwnRun = false;
	private _isOpenDialog = false;
	private _dialog: NbDialogRef<any> = null;
	private _timeZoneManager = TimeZoneManager;
	private _remoteSleepLock = false;
	private _isReady = false;
	private _session: moment.Moment = null;
	private hasActiveTaskPermissions = false;
	private timerSubscription: Subscription | null = null;
	@ViewChild('dialogOpenBtn') btnDialogOpen: ElementRef<HTMLElement>;
	public start$: BehaviorSubject<boolean> = new BehaviorSubject(false);
	userData: any;
	organization: any = {};
	errors: any = {};
	note: String = null;
	public todayDuration$: BehaviorSubject<any> = new BehaviorSubject('--h --m');
	public weeklyDuration$: BehaviorSubject<any> = new BehaviorSubject('--h --m');
	public userOrganization$: BehaviorSubject<any> = new BehaviorSubject({});
	public lastScreenCapture$: BehaviorSubject<any> = new BehaviorSubject({});
	public processing$ = new BehaviorSubject(this.processingStatus);
	userPermission: any = [];
	quitApp = false;
	employeeId = null;
	argFromMain = null;
	token = null;
	apiHost = null;
	screenshots$: BehaviorSubject<any> = new BehaviorSubject([]);
	selectedTimeSlot: any = null;
	lastTimeSlot = null;
	invalidTimeLog = null;
	loading = false;
	isProcessingEnabled = false;
	appSetting$: BehaviorSubject<any> = new BehaviorSubject(null);
	isExpand$: BehaviorSubject<boolean> = new BehaviorSubject(false);
	isCollapse$: BehaviorSubject<boolean> = new BehaviorSubject(true);
	dialogType = {
		// GARD: the bin of the last screenshot deletes its time slot too (up to 10 minutes of work). The dialog
		// says so, and its buttons say what they do (`yes`, `no`: the other dialogs keep Yes and No).
		deleteLog: {
			name: 'deleteLog',
			message: 'TIMER_TRACKER.DIALOG.REMOVE_SCREENSHOT',
			yes: 'TIMER_TRACKER.DIALOG.REMOVE_SCREENSHOT_CONFIRM',
			no: 'BUTTONS.CANCEL'
		},
		changeClient: {
			name: 'changeClient',
			message: 'TIMER_TRACKER.DIALOG.CHANGE_CLIENT'
		},
		timeTrackingOption: {
			name: 'timeTrackingOption',
			message: 'TIMER_TRACKER.DIALOG.RESUME_TIMER'
		}
	};
	timerStatus: any;
	expandIcon = 'arrow-right';
	smartTableSettings: object;
	tableData = [];
	isTrackingEnabled = true;
	/** Plays the screenshot sound the main process asks for (`play_sound`). */
	sound = new SoundFilePlayer();
	/** The start and stop sounds (#7141), off unless switched on in the settings. */
	private readonly _timerSound = inject(TimerSoundService);
	private readonly _timerStartRequest = inject(TimerStartRequestService);
	private dialogRequest$ = new Subject<{ dialog: TemplateRef<any>; option: any }>();
	private _remoteLastTimeSlot$: Promise<ITimeSlot | null> | null = null;
	/**
	 * Bumped by every local capture and every clear of the panel: a pending server lookup whose
	 * generation moved on is stale and must not touch the screen or the local storage.
	 */
	private _captureGeneration = 0;
	private readonly logout$ = new Subject<void>();

	constructor(
		private electronService: ElectronService,
		private timeTrackerService: TimeTrackerService,
		private readonly dialogService: NbDialogService,
		private toastrService: NbToastrService,
		private sanitize: DomSanitizer,
		private _ngZone: NgZone,
		private iconLibraries: NbIconLibraries,
		private _errorHandlerService: ErrorHandlerService,
		private _nativeNotifier: NativeNotificationService,
		private _toastrNotifier: ToastrNotificationService,
		private _store: Store,
		private _loggerService: LoggerService,
		private _timeTrackerStatus: TimeTrackerStatusService,
		private _timeSlotQueueService: TimeSlotQueueService,
		private _imageViewerService: ImageViewerService,
		private _authStrategy: AuthStrategy,
		private _translateService: TranslateService,
		private _alwaysOnService: AlwaysOnService,
		private _actions: Actions,
		@Inject(GAUZY_ENV)
		private readonly _environment: any,
		private readonly _activityWatchViewService: ActivityWatchViewService,
		private readonly _languageElectronService: LanguageElectronService,
		private readonly clientSelectorService: ClientSelectorService,
		private readonly teamSelectorService: TeamSelectorService,
		private readonly projectSelectorService: ProjectSelectorService,
		private readonly taskSelectorService: TaskSelectorService,
		private readonly noteService: NoteService,
		private readonly timeTrackerQuery: TimeTrackerQuery,
		private readonly timeTrackerStore: TimeTrackerStore,
		private readonly timeTrackerFormService: TimeTrackerFormService,
		private readonly cdr: ChangeDetectorRef,
		private readonly router: Router,
		private readonly _auditLogService: AuditLogService,
		private readonly _screenCaptureService: ScreenCaptureWebRTCService,
		private readonly _organizationSwitchService: OrganizationSwitchService,
		private readonly _connectivityNotifier: ConnectivityNotifierService,
		private readonly _selectionPrefill: SelectionPrefillService,
		private readonly _webPortal: WebPortalService,
		private readonly _sessionIdentity: SessionIdentityService
	) {
		this.iconLibraries.registerFontPack('font-awesome', {
			packClass: 'fas',
			iconClassPrefix: 'fa'
		});
		this._permissions$
			.pipe(
				filter((permissions: any[]) => permissions.length > 0),
				tap((permissions: any[]) => {
					this.taskSelectorService.hasPermission = hasAllPermissions(
						permissions,
						PermissionsEnum.ORG_TASK_ADD
					);
					this.clientSelectorService.hasPermission = hasAnyPermission(
						permissions,
						...ORGANIZATION_CONTACT_CREATE_PERMISSIONS
					);
					this.projectSelectorService.hasPermission = hasAllPermissions(
						permissions,
						PermissionsEnum.ORG_PROJECT_ADD
					);
					this.hasActiveTaskPermissions = hasAllPermissions(
						permissions,
						PermissionsEnum.ORG_TEAM_EDIT_ACTIVE_TASK,
						PermissionsEnum.ALL_ORG_EDIT
					);
				}),
				untilDestroyed(this)
			)
			.subscribe();
		this.isOffline$
			.pipe(
				tap((value) => {
					this._store.isOffline = value;
				}),
				untilDestroyed(this)
			)
			.subscribe();
	}

	private get _isOffline(): boolean {
		return this._isOffline$.getValue();
	}

	private get _lastTotalWorkedToday(): number {
		return this._lastTotalWorkedToday$.getValue();
	}

	private get _lastTotalWorkedWeek(): number {
		return this._lastTotalWorkedWeek$.getValue();
	}

	public get selectedTeam(): IOrganizationTeam {
		return this.teamSelectorService.selected;
	}

	public get selectedTask(): ITask {
		return this.taskSelectorService.selected;
	}

	private _timeRun$: BehaviorSubject<string> = new BehaviorSubject('00:00:00');

	public get timeRun$(): Observable<string> {
		return this._timeRun$.asObservable();
	}

	private _isOffline$: BehaviorSubject<boolean> = new BehaviorSubject(false);

	public get isOffline$(): Observable<boolean> {
		return this._isOffline$.asObservable();
	}

	private _inQueue$: BehaviorSubject<ViewQueueStateUpdater> = new BehaviorSubject({ size: 0, inProgress: false });

	private readonly _inScreenshotQueue$: BehaviorSubject<ViewQueueStateUpdater> = new BehaviorSubject({ size: 0, inProgress: false });

	public get inQueue$(): Observable<ViewQueueStateUpdater> {
		return this._inQueue$.asObservable();
	}

	public get inScreenshotQueue$(): Observable<ViewQueueStateUpdater> {
		return this._inScreenshotQueue$.asObservable();
	}

	private _isRefresh$: BehaviorSubject<boolean> = new BehaviorSubject(false);

	public get isRefresh$(): Observable<boolean> {
		return this._isRefresh$.asObservable();
	}

	private _weeklyLimit$: BehaviorSubject<number> = new BehaviorSubject(Infinity);

	public get weeklyLimit$(): Observable<number> {
		return this._weeklyLimit$.asObservable();
	}

	private _isOver$: BehaviorSubject<boolean> = new BehaviorSubject(false);

	public get isOver$(): Observable<boolean> {
		return this._isOver$.asObservable();
	}

	public get start(): boolean {
		return this.start$.getValue();
	}

	public get todayDuration(): any {
		return this.todayDuration$.getValue();
	}

	public get userOrganization(): any {
		return this.userOrganization$.getValue();
	}

	public get lastScreenCapture(): any {
		return this.lastScreenCapture$.getValue();
	}

	get screenshots(): any[] {
		return this.screenshots$.getValue();
	}

	get appSetting(): any {
		return this.appSetting$.getValue();
	}

	get isExpand(): boolean {
		return this.isExpand$.getValue();
	}

	public get inQueue(): ViewQueueStateUpdater {
		return this._inQueue$.getValue();
	}

	public get inScreenshotQueue(): ViewQueueStateUpdater {
		return this._inScreenshotQueue$.getValue();
	}

	public get _weeklyLimit(): number {
		return this._weeklyLimit$.getValue();
	}

	public get isRemoteTimer(): boolean {
		return this._startMode === TimerStartMode.REMOTE;
	}

	/** `true` while the organization is being switched; the Start button is disabled meanwhile. */
	public get isSwitchingOrganization$(): Observable<boolean> {
		return this._organizationSwitchService.isSwitching$;
	}

	/** The web app's address, `null` where it is unknown (a custom server): the footer link shows only when known. */
	public get webPortalUrl$(): Observable<string | null> {
		return this._webPortal.baseUrl$;
	}

	/** Opens the employee's time and activity of today in the web app (#9517). */
	public async openWebPortal(): Promise<void> {
		try {
			await this._webPortal.openTimeActivities(this._store.organizationId, this.userData?.employee?.id);
		} catch (error) {
			this._errorHandlerService.handleError(error);
		}
	}

	/** Records whether the time tracker is offline, and tells the user when that changed (#8415). */
	private _setOffline(isOffline: boolean): void {
		this._connectivityNotifier.notify(this._isOffline, isOffline, this.inQueue.size);
		this._isOffline$.next(isOffline);
	}

	private async resetAtMidnight() {
		if (TimeTrackerDateManager.isMidnight) {
			try {
				// An internal split for the new day, not the user stopping and starting: no start or stop sound (#7141)
				await this._timerSound.quietly(() => this.restart());
			} catch (error) {
				this._errorHandlerService.handleError(error);
			}
		}
	}

	/**
	 * Cancel the BLOCK_DELAY lock that toggleStart arms after every stop.
	 * Must be called whenever the lock needs to be force-released before the
	 * timer fires naturally (e.g. during a restart sequence).
	 */
	private _resetProcessingLock(): void {
		this._cancelBlockDelayTimer();
		this.isProcessingEnabled = false;
		this.loading = false;
	}

	/**
	 * Cancel only the pending BLOCK_DELAY auto-unblock timer without touching
	 * isProcessingEnabled or loading. Use this when the restart path needs to
	 * prevent the timer from firing mid-callback while still keeping the
	 * processing guard active until the restart is ready to proceed.
	 */
	private _cancelBlockDelayTimer(): void {
		if (this.timerSubscription) {
			this.timerSubscription.unsubscribe();
			this.timerSubscription = null;
		}
	}

	private countDuration(count, isForcedSync?: boolean): void {
		if (!this.start || isForcedSync) {
			this._lastTotalWorkedToday$.next(count.todayDuration);
			this._lastTotalWorkedWeek$.next(count.weekDuration);
			this._alwaysOnService.update('00:00:00', this._lastTotalWorkedToday);
		}
	}

	private async _deleteSyncedTimeslot() {
		try {
			await this.getTimerStatus(this.argFromMain);
			if (this.timerStatus.running && this.start) {
				this._auditLogService.timerAuditLogInfo(`Timer is currently running. Stopping timer before deleting time slot with ID: ${this.selectedTimeSlot.id}`);
				await this.toggleStart(false);
			}
			const res = await this.timeTrackerService.deleteTimeSlot({
				...this.argFromMain,
				timeSlotId: this.selectedTimeSlot.id
			});
			if (res) {
				// Delete selected time slot and return last time slot
				const timeSlotId = await this.electronService.ipcRenderer.invoke(
					'DELETE_TIME_SLOT',
					this.selectedTimeSlot.id
				);
				this.selectedTimeSlot.id = timeSlotId;
				if (!timeSlotId) {
					// The slot came from the server (no local capture yet): drop it from the screen and
					// let the refresh below look the next one up instead of reusing the cached answer.
					this.clearLastScreenCapture();
				}
				// Refresh screen
				await Promise.allSettled([this.getTodayTime(true), this.getLastTimeSlotImage({ timeSlotId })]);
			}
		} catch (e) {
			console.log('error on delete', e);
		}
	}

	/**
	 * Check if user have required authorization to use time tracker
	 */
	private _passedAllAuthorizations(): boolean {
		let isPassed = false;
		// Verify if tracking is enabled
		if (!this.userData?.employee?.isTrackingEnabled) {
			this._toastrNotifier.error(this._translateService.instant('TIMER_TRACKER.TOASTR.CANT_RUN_TIMER'));
			isPassed = false;
		}
		// Verify work status of user
		else if (
			!this.userData?.employee?.startedWorkOn ||
			!this.userData?.employee?.isActive ||
			this.userData?.employee?.workStatus
		) {
			// Verify if user are already started to work for organization, if yes you can run time tracker else no
			if (!this.userData?.employee?.startedWorkOn) {
				this._toastrNotifier.error(this._translateService.instant('TIMER_TRACKER.TOASTR.NOT_AUTHORIZED'));
			}
			// Verify if user are deleted for organization, if yes can't run time tracker
			if (this.userData?.employee?.startedWorkOn && !this.userData?.employee?.isActive) {
				this._toastrNotifier.error(this._translateService.instant('TIMER_TRACKER.TOASTR.ACCOUNT_DELETED'));
			}
			isPassed = false;
		} else isPassed = true;
		return isPassed;
	}

	private async _mappingScreenshots(args: any[]): Promise<void> {
		try {
			let screenshots = await Promise.all(
				args.map(async (arg) => {
					if (!arg.screenshots.length) return null;
					const fullUrl = 'data:image/png;base64,' + arg.screenshots[0].b64img;
					const thumbUrl = await compressImage(fullUrl, 320, 200);
					return {
						textTime: moment(arg.recordedAt).fromNow(),
						createdAt: arg.recordedAt,
						recordedAt: arg.recordedAt,
						id: arg.id,
						fullUrl,
						thumbUrl
					};
				})
			);
			screenshots = screenshots.filter((screenshot) => !!screenshot);
			if (screenshots.length > 0) {
				const [lastCaptureScreen] = screenshots;
				console.log('Last Capture Screen:', lastCaptureScreen);
				this.lastScreenCapture$.next(lastCaptureScreen);
				this.screenshots$.next(screenshots);
				console.log('screenshots from db', screenshots);
				await this.localImage(this.lastScreenCapture.thumbUrl);
			}
		} catch (error) {
			this._errorHandlerService.handleError(error);
		}
	}

	private async _toggle(timer: any, onClick: boolean) {
		try {
			const { lastTimer, isStarted } = timer;

			const remoteTimer = this._timeTrackerStatus.remoteTimer;
			const isRemoteTimerRunning = remoteTimer && remoteTimer.running;
			const isInRemoteStartMode = this._startMode === TimerStartMode.REMOTE;
			const isLocalTimerNotStarted = !isStarted;
			const isToggleModeValid = this.xor(isLocalTimerNotStarted, isRemoteTimerRunning);

			const isRemote = (isToggleModeValid && isInRemoteStartMode) || !onClick;

			const params = {
				token: this.token,
				note: this.noteService.note,
				projectId: this.projectSelectorService.selectedId,
				taskId: this.taskSelectorService.selectedId,
				organizationId: this._store.organizationId,
				tenantId: this._store.tenantId,
				organizationContactId: this.clientSelectorService.selectedId,
				apiHost: this.apiHost
			};

			let timelog = null;

			console.log('[TIMER_STATE]', lastTimer);

			if (isStarted) {
				if (!this._isOffline && !this._remoteSleepLock) {
					try {
						await this.electronService.ipcRenderer.invoke('UPDATE_SYNC_STATE', {
							actionType: TimerActionTypeEnum.START_TIMER,
							data: {
								timerId: lastTimer.id,
								state: TimerSyncStateEnum.SYNCING
							}
						});
						this._auditLogService.timerAuditLogInfo(`Sending to API timer with ID: ${lastTimer.id} in ${isRemote ? 'remote' : 'local'} mode`);
						timelog = isRemote
							? this._timeTrackerStatus.remoteTimer.lastLog
							: await this.preventDuplicateApiRequest({ ...lastTimer, ...params }, (payload) =>
								this.timeTrackerService.toggleApiStart(payload)
							);
						if (timelog?.id) {
							this._auditLogService.timerAuditLogInfo(`Timer Started with timelog id ${timelog.id}`);
							if (!isRemote) {
								this.noteOwnRun(timelog.id);
							}
						} else {
							await this._auditLogService.timerAuditLogError(`Timer Starting failed with response ${JSON.stringify(timelog)}`);
						}
						await this.electronService.ipcRenderer.invoke('UPDATE_SYNC_STATE', {
							actionType: TimerActionTypeEnum.START_TIMER,
							data: {
								timerId: lastTimer.id,
								state: timelog?.id ? TimerSyncStateEnum.SYNCED : TimerSyncStateEnum.FAILED,
							}
						});
					} catch (error) {
						lastTimer.isStartedOffline = true;
						await this.electronService.ipcRenderer.invoke('UPDATE_SYNC_STATE', {
							actionType: TimerActionTypeEnum.START_TIMER,
							data: {
								timerId: lastTimer.id,
								state: TimerSyncStateEnum.FAILED
							}
						});
						await this._auditLogService.timerAuditLogError(`Starting timer error with ID: ${lastTimer.id}`);
						this._loggerService.error(error);
					}
				}
			} else {
				if (!this._isOffline) {
					try {
						// Combine all conditions into a single descriptive boolean
						const isRetrieveRemoteLog =
							!isRemoteTimerRunning ||
							isRemote ||
							this._remoteSleepLock ||
							(this.isRemoteTimer && (this._isSpecialLogout || this.quitApp));

						if (isRetrieveRemoteLog) {
							// Retrieve remote timer log
							timelog = this._timeTrackerStatus.remoteTimer.lastLog;
						} else {
							// Create request parameters only when necessary
							const requestParams = {
								...params,
								...lastTimer
							};
							await this.electronService.ipcRenderer.invoke('UPDATE_SYNC_STATE', {
								actionType: TimerActionTypeEnum.STOP_TIMER,
								data: {
									timerId: lastTimer.id,
									state: TimerSyncStateEnum.SYNCING
								}
							});
							this._auditLogService.timerAuditLogInfo(`Sending stop timer to API with ID: ${lastTimer.id}`);
							// Execute API request to stop timer and store the result in timelog
							timelog = await this.preventDuplicateApiRequest(requestParams, (payload) =>
								this.timeTrackerService.toggleApiStop(payload)
							);
							if (timelog.id) {
								this._auditLogService.timerAuditLogInfo(`Timer stopped with timelogId ${timelog.id} and duration ${timelog.duration} second(s)`);
							} else {
								await this._auditLogService.timerAuditLogError(`Timer stopping failed with response ${JSON.stringify(timelog)}`);
							}
							await this.electronService.ipcRenderer.invoke('UPDATE_SYNC_STATE', {
								actionType: TimerActionTypeEnum.STOP_TIMER,
								data: {
									timerId: lastTimer.id,
									state: TimerSyncStateEnum.SYNCED,
									duration: timelog.duration
								}
							});
						}
					} catch (error) {
						// Handle any error during the process
						lastTimer.isStoppedOffline = true;
						await this._auditLogService.timerAuditLogError(`Error stop timer to API with ID: ${lastTimer.id}, ${error.message}`);
						await this.electronService.ipcRenderer.invoke('UPDATE_SYNC_STATE', {
							actionType: TimerActionTypeEnum.STOP_TIMER,
							data: {
								timerId: lastTimer.id,
								state: TimerSyncStateEnum.FAILED
							}
						});
						await this.electronService.ipcRenderer.invoke('MARK_AS_STOPPED_OFFLINE');
						this._loggerService.error(error);
					}
				}
			}

			asapScheduler.schedule(async () => {
				try {
					await this.electronService.ipcRenderer.invoke('UPDATE_SYNCED_TIMER', {
						lastTimer: timelog,
						...lastTimer,
						...(!lastTimer.startedAt && timelog?.startedAt ? { startedAt: timelog.startedAt } : {})
					});
					await this.getTimerStatus(params);
				} catch (error) {
					this._errorHandlerService.handleError(error);
				}
			});
		} catch (error) {
			let messageError = error.message;
			if (messageError.includes('Http failure response')) {
				messageError = `Can't connect to api server`;
			} else {
				messageError = 'Internal server error';
			}
			this._toastrNotifier.error(messageError);
			this._loggerService.info(`Timer Toggle Catch: ${moment().format()}`, error);
			this.loading = false;
			this.isProcessingEnabled = false;
		}
	}

	private async loadStatuses(): Promise<void> {
		if (!this._store.organizationId && !this._store.tenantId) {
			return;
		}

		const { organizationId, tenantId } = this._store;

		this._store.statuses = await this.timeTrackerService.statuses({
			tenantId,
			organizationId,
			...(this.projectSelectorService.selectedId
				? {
					projectId: this.projectSelectorService.selectedId
				}
				: {})
		});
	}

	ngOnInit(): void {
		this.checkPendingInstallations();
		this._lastTotalWorkedToday$
			.pipe(
				tap((todayDuration: number) => {
					this.todayDuration$.next(
						moment.duration(todayDuration, 'seconds').format('hh[h] mm[m]', { trim: false, trunc: true })
					);
					this.electronService.ipcRenderer.send('update_tray_time_update', this.todayDuration);
					this.electronService.ipcRenderer.send('update_tray_time_title', {
						timeRun: moment.duration(todayDuration, 'seconds').format('hh:mm:ss', { trim: false })
					});
				}),
				untilDestroyed(this)
			)
			.subscribe();

		this._timeRun$
			.pipe(
				tap((current: string) => {
					this._alwaysOnService.update(current, this._lastTotalWorkedToday);
				}),
				untilDestroyed(this)
			)
			.subscribe();

		this._lastTotalWorkedWeek$
			.pipe(
				tap((weekDuration: number) => {
					this.weeklyDuration$.next(
						moment.duration(weekDuration, 'seconds').format('hh[h] mm[m]', { trim: false, trunc: true })
					);
					this._isOver$.next(weekDuration > this._weeklyLimit * 3600);
				}),
				untilDestroyed(this)
			)
			.subscribe();

		this.start$
			.pipe(
				tap((isStart: boolean) => {
					this._alwaysOnService.run(isStart ? AlwaysOnStateEnum.STARTED : AlwaysOnStateEnum.STOPPED);
					this._activityWatchViewService.isTimerRunning$.next(isStart);
				}),
				filter((isStart: boolean) => !isStart),
				tap(() => {
					this.timeTrackerStore.update({ isEditing: false });
					this._timeRun$.next('00:00:00');
					this._lastTime = 0;
					this._taskClockOffset = 0;
				}),
				untilDestroyed(this)
			)
			.subscribe();

		this._timeTrackerStatus.external$
			.pipe(
				filter((remoteTimer: IRemoteTimer) => {
					const { state } = this.timeTrackerQuery.ignition;
					const isTransitional = [
						IgnitionState.STOPPING,
						IgnitionState.STARTING,
						IgnitionState.RESTARTING
					].includes(state);
					return (
						!isTransitional &&
						!!remoteTimer.lastLog &&
						this.xor(this.start, remoteTimer.running) &&
						!this._isLockSyncProcess &&
						this._isReady &&
						this.inQueue.size === 0
					);
				}),
				tap(async (remoteTimer: IRemoteTimer) => {
					this.timeTrackerFormService.setState({
						clientId: remoteTimer.lastLog.organizationContactId,
						teamId: remoteTimer.lastLog.organizationTeamId,
						projectId: remoteTimer.lastLog.projectId,
						note: remoteTimer.lastLog.description,
						taskId: remoteTimer.lastLog.taskId
					});
					if (!this.isProcessingEnabled) {
						// GARD: a run of this computer left going on the server is carried on or closed, not mirrored.
						if (remoteTimer.running && !this.start && (await this.takeOverOwnRun(remoteTimer)) === 'closed') {
							return;
						}
						this._auditLogService.timerAuditLogInfo(`Timer triggered ${remoteTimer.running ? 'start' : 'stop'} from current server timer status`)
						await this.toggleStart(remoteTimer.running, false);
					}
				}),
				untilDestroyed(this)
			)
			.subscribe();

		this._timeSlotQueueService.updater$
			.pipe(
				distinctUntilChange(),
				tap((interval) => from(this.getLastTimeSlotImage(interval))),
				untilDestroyed(this)
			)
			.subscribe();

		this._timeSlotQueueService.viewQueueStateUpdater$
			.pipe(
				tap(({ inProgress }) =>
					this._inQueue$.next({
						...this.inQueue,
						inProgress
					})
				),
				untilDestroyed(this)
			)
			.subscribe();

		this.userOrganization$
			.pipe(
				tap((organization: IOrganization) => (TimeTrackerDateManager.organization = organization)),
				untilDestroyed(this)
			)
			.subscribe();

		// Switched to another organization: the reload that follows must not reuse the screenshots of the one left, nor
		// the cached server lookup of its latest ones; a lookup still pending for it is dropped as well.
		this._organizationSwitchService.organizationEntered$
			.pipe(
				tap(() => this.clearLastScreenCapture()),
				// The switch cleared the selection: the new organization's last time log may prefill it again.
				tap(() => this._selectionPrefill.reset()),
				untilDestroyed(this)
			)
			.subscribe();

		this._alwaysOnService.state$
			.pipe(
				filter((state: AlwaysOnStateEnum) => {
					const { state: ignitionState } = this.timeTrackerQuery.ignition;
					const isTransitional = [
						IgnitionState.STOPPING,
						IgnitionState.STARTING,
						IgnitionState.RESTARTING
					].includes(ignitionState);
					return !isTransitional && state === AlwaysOnStateEnum.LOADING;
				}),
				concatMap(() => this.toggleStart(!this.start, true)),
				untilDestroyed(this)
			)
			.subscribe();

		// A start asked from outside this screen (a task clicked in the task table): started as from Start,
		// unless the timer already runs or is between states.
		this._timerStartRequest.requests$
			.pipe(
				filter(() => !this.start && this.timeTrackerQuery.ignition.state === IgnitionState.STOPPED),
				concatMap(() => {
					this._auditLogService.timerAuditLogInfo('Timer start from the task table');
					return this.toggleStart(true);
				}),
				untilDestroyed(this)
			)
			.subscribe();

		this._isRefresh$
			.asObservable()
			.pipe(
				tap((isRefreshing) => this.timeTrackerStore.update({ isRefreshing })),
				untilDestroyed(this)
			)
			.subscribe();
		this.isExpand$
			.asObservable()
			.pipe(
				tap((isExpanded) => this.timeTrackerStore.update({ isExpanded })),
				untilDestroyed(this)
			)
			.subscribe();

		this.timeTrackerQuery.ignition$
			.pipe(
				filter(({ state }) => state === IgnitionState.RESTARTING),
				concatMap(async ({ data }) => {
					this.isProcessingEnabled = true;
					// GARD: a failed change (no network, the server refuses) used to end this stream for good:
					// the dialog kept spinning and no later "Apply" was handled until the program was restarted.
					const before = this.timeTrackerFormService.getState();
					try {
						this.timeTrackerFormService.setState(data);
						const session: moment.Moment = this._session?.clone();
						const sessionLog = await this.silentRestart();
						return { sessionLog, session };
					} catch (error) {
						await this.onRestartFailed(error, before);
						return null;
					}
				}),
				filter(Boolean),
				tap(({ session, sessionLog }) => {
					// The employee chose what the timer runs with: a break the timer switched to is over.
					this._breakSince = null;
					this.carryOnSession(session, sessionLog);
					// Update store state directly after restarting: RESTARTED for the change dialog, which closes on
					// it, then STARTED, as the dialog would set, for a restart without the dialog (the task table).
					this.timeTrackerStore.ignition({ state: IgnitionState.RESTARTED });
					this.timeTrackerStore.ignition({ state: IgnitionState.STARTED });
				}),
				untilDestroyed(this)
			)
			.subscribe();

		// A short sound when this computer starts or stops tracking, if switched on in the settings (#7141)
		this._timerSound.watch(this.timeTrackerQuery.ignition$).pipe(untilDestroyed(this)).subscribe();

		this.timeTrackerQuery.isEditing$
			.pipe(
				filter((editing) => editing && !this._isOffline),
				concatMap(
					() =>
						this.dialogService.open(TimerTrackerChangeDialogComponent, {
							backdropClass: 'backdrop-blur',
							closeOnBackdropClick: false
						}).onClose
				),
				// GARD: a dialog closed without changes (Cancel, Escape) ends the editing too, or the
				// pencil stays hidden until the timer stops.
				tap((value) => {
					if (!value) {
						this.timeTrackerStore.update({ isEditing: false });
					}
				}),
				filter(Boolean),
				tap((value) => this.timeTrackerFormService.setState(value)),
				untilDestroyed(this)
			)
			.subscribe();

		// Dialog handling with exhaustMap
		this.dialogRequest$
			.pipe(
				exhaustMap(({ dialog, option }) => {
					this.selectedTimeSlot = this.lastTimeSlot;
					this._dialog = this.dialogService.open(dialog, {
						context: { ...this.dialogType[option.type] },
						backdropClass: 'backdrop-blur'
					});
					return this._dialog.onClose.pipe(
						mergeMap(async (selectedOption) => {
							if (selectedOption) {
								switch (option.type) {
									case this.dialogType.deleteLog.name:
										return from(this.deleteTimeSlot());
									case this.dialogType.timeTrackingOption.name:
										this._isOpenDialog = false;
										this._auditLogService.timerAuditLogInfo(`Timer ${this.start ? 'stop' : 'start'} from dialog confirmation`);
										return from(this.toggleStart(true));
									default:
										return of(null);
								}
							} else if (this.start && option.type === this.dialogType.timeTrackingOption.name) {
								this._isOpenDialog = false;
								if (this.start) {
									this._auditLogService.timerAuditLogInfo(`Timer stop from dialog cancellation`);
									return from(this.toggleStart(false));
								}
							}
							return of(null);
						})
					);
				}),
				untilDestroyed(this)
			)
			.subscribe();

		// Logout handling with exhaustMap to prevent multiple logouts
		this.logout$
			.asObservable()
			.pipe(
				tap(() =>
					this.processing$.next({
						state: true,
						message: this._translateService.instant('TIMER_TRACKER.LOADING.LOGOUT_IN_PROGRESS')
					})
				),
				exhaustMap(() =>
					timer(3000).pipe(
						switchMap(() => this._authStrategy.logout()),
						tap(() => this.afterLogout())
					)
				),
				untilDestroyed(this)
			)
			.subscribe();
	}

	public xor(a: boolean, b: boolean): boolean {
		return (a && !b) || (!a && b);
	}

	prepareWindow() {
		/* initiate screenshot to prevent window sizing */
		setTimeout(async () => {
			try {
				const isWayland = await this.electronService.ipcRenderer.invoke('GET_IS_WAYLAND');
				if (!isWayland) {
					const thumbSize = {
						width: 320,
						height: 240
					};
					await this.electronService.desktopCapturer.getSources({ types: ['screen'], thumbnailSize: thumbSize });
				}
			} catch (error) {
				console.error('Error preparing window:', error);
			}
		}, 500);
	}

	ngAfterViewInit(): void {
		this.prepareWindow();

		this.electronService.ipcRenderer.on('timer_push', (event, arg) =>
			this._ngZone.run(async () => {
				await this.setTime(arg);
			})
		);

		this.electronService.ipcRenderer.on('timer_tracker_show', (event, arg) =>
			this._ngZone.run(async () => {
				// GARD: never load or start anything with the employee of one account and the token of another.
				if (!(await this._sessionIdentity.ensure())) {
					this._loggerService.error(
						'The stored user is not the account of the token and could not be corrected: signing out.'
					);
					this.logout();
					return;
				}
				if (!this._store.user?.employee) return;
				this._setOffline(typeof arg.isOffline !== 'undefined' ? arg.isOffline : this._isOffline);
				this._store.host = arg.apiHost;
				this.apiHost = arg.apiHost;
				void this._webPortal.refresh(arg.apiHost);
				this.argFromMain = arg;
				this.token = arg.token;
				this._activityWatchViewService.aw$.next(!!arg.aw?.isAw);
				this.appSetting$.next(arg.settings);
				this._timeZoneManager.changeZone(this.appSetting?.zone || ZoneEnum.LOCAL);
				if (!this._isReady && this.appSetting?.alwaysOn) {
					this.electronService.ipcRenderer.send('show_ao');
				}
				const savedSelection = {
					clientId: arg.organizationContactId,
					teamId: arg.organizationTeamId,
					projectId: arg.projectId,
					taskId: arg.taskId,
					note: arg.note
				};
				// The saved selection goes back over the form: a prefill under way would take it for the user's own
				// choice and stop for good. It is dropped (what it chose taken back), and the one below starts over.
				this._selectionPrefill.cancel();
				this.timeTrackerFormService.setState(savedSelection);
				const parallelizedTasks: Promise<void>[] = [
					this.loadStatuses(),
					this.clientSelectorService.load(),
					this.projectSelectorService.load(),
					this.teamSelectorService.load(),
					this.taskSelectorService.load(),
					this.getTodayTime(),
					this.setTimerDetails(),
					this.getLastTimeSlotImage(arg)
				];
				await Promise.allSettled(parallelizedTasks);
				// GARD: a project and a task of two different projects left over by an earlier version are not kept
				// for the next start. A running timer is left alone: it shows what it runs with.
				if (!this.start && (await this.timeTrackerFormService.dropTaskOfAnotherProject())) {
					this._auditLogService.timerAuditLogInfo(
						'The selected task was cleared: it is not a task of the selected project.'
					);
				}
				this._isReady = true;
				this._isRefresh$.next(false);
				if (!this._isLockSyncProcess && this.inQueue.size > 0) {
					this.electronService.ipcRenderer.send('check-interrupted-sequences');
				}
				// A device without a selection of its own takes over the employee's last time log (#7753). Nothing more is
				// chosen once a start begins: `START_TIMER` sends the selection shown then (the selectors' stores).
				void this._selectionPrefill.prefill(
					() => this.start || this._organizationSwitchService.isStartingTimer,
					savedSelection
				);
			})
		);

		this.electronService.ipcRenderer.on('start_from_tray', async (event, arg) =>
			this._ngZone.run(async () => {
				this._activityWatchViewService.aw$.next(!!arg.aw?.isAw);
				await this.setTimerDetails();
				this._auditLogService.timerAuditLogInfo(`Timer start from tray`);
				await this.toggleStart(true);
			})
		);

		this.electronService.ipcRenderer.on('start_timer_anyway', async (_, arg) => {
			this._ngZone.run(async () => {
				await this.setTimerDetails();
				await this.toggleStart(true, true, true);
			})
		});

		this.electronService.ipcRenderer.on('stop_from_tray', (event, arg) =>
			this._ngZone.run(async () => {
				// Check if arg is defined and has the quitApp property set to true
				if (arg?.quitApp) {
					// Set the quitApp flag to true
					this.quitApp = true;
					this.processing$.next(this.processingStatus);
				}

				// Check if quitApp flag is already set, and if so, force stop the timer and return
				if (this.quitApp) {
					await this.stopTimer(!this.isRemoteTimer, true);
					return;
				}

				console.log('stop_from_tray this.start=', this.start);

				// Check if the start flag is set, and if so, toggle the start state to false
				if (this.start) {
					this._auditLogService.timerAuditLogInfo(`Timer stop from tray`);
					await this.toggleStart(false);
				} else {
					console.log('this.start is false, doing nothing.');
				}
			})
		);

		this.electronService.ipcRenderer.on('set_project_task_reply', (event, arg) =>
			this._ngZone.run(async () => {
				this._activityWatchViewService.aw$.next(arg.aw && arg.aw.isAw ? arg.aw.isAw : false);
			})
		);

		this.electronService.ipcRenderer.on('take_screenshot', (event, arg) =>
			this._ngZone.run(async () => {
				try {
					this._loggerService.info(`Take Screenshot::`, arg);
					const screens = [];
					const thumbSize = this.determineScreenshot(arg.screenSize);
					this._auditLogService.screenshotLogInfo(`Requesting screenshot image from electron with dimensions ${thumbSize.width}x${thumbSize.height}`);
					const sources = await this.electronService.desktopCapturer.getSources({
						types: ['screen'],
						thumbnailSize: thumbSize
					});
					this._auditLogService.screenshotLogInfo(`Got screenshot image from electron with dimensions ${thumbSize.width}x${thumbSize.height}: ${sources.length} sources found`);
					sources.forEach((source) => {
						this._loggerService.info(`screenshot_res:`, JSON.stringify(source));
						screens.push({
							img: source.thumbnail.toPNG(),
							name: source.name,
							id: source.display_id
						});
						// this._loggerService.info('screenshot data::', JSON.stringify(screens));
					});
					if (!arg.isTemp) {
						event.sender.send('save_screen_shoot', {
							screens: screens,
							timeSlotId: arg.timeSlotId,
							quitApp: this.quitApp
						});
					} else {
						event.sender.send('save_temp_screenshot', {
							screens: screens,
							timeSlotId: arg.timeSlotId,
							quitApp: this.quitApp
						});
					}
				} catch (error) {
					this._auditLogService.screenshotLogError(`Error taking screenshot: ${error.message}`);
					this._errorHandlerService.handleError(error);
				}
			})
		);

		this.electronService.ipcRenderer.on('refresh_time_log', (event, arg) =>
			this._ngZone.run(async () => {
				await this.getTodayTime();
			})
		);

		this.electronService.ipcRenderer.on('show_last_capture', (event, arg) =>
			this._ngZone.run(async () => {
				await this.getLastTimeSlotImage(arg);
			})
		);

		this.electronService.ipcRenderer.on('last_capture_local', (event, arg) =>
			this._ngZone.run(() => {
				console.log('Last Capture Screenshot:');
				this._captureGeneration++;
				this.lastScreenCapture$.next({
					fullUrl: this.sanitize.bypassSecurityTrustUrl(arg.fullUrl),
					thumbUrl: this.sanitize.bypassSecurityTrustUrl(arg.fullUrl),
					textTime: moment().fromNow(),
					createdAt: Date.now(),
					recordedAt: Date.now()
				});
				this.screenshots$.next([...this.screenshots]);
			})
		);

		this.electronService.ipcRenderer.on('get_user_detail', (event, arg) =>
			this._ngZone.run(async () => {
				try {
					const res = await this.timeTrackerService.getUserDetail();
					if (res) {
						event.sender.send('user_detail', res);
					}
				} catch (error) {
					console.log('[User Error]: ', error);
				}
			})
		);

		this.electronService.ipcRenderer.on('update_setting_value', (event, arg) =>
			this._ngZone.run(() => {
				this.appSetting$.next(arg);
			})
		);

		// GARD: not sent for a sleep of the computer or a locked screen any more (the timer counts on, see
		// DesktopPowerManager): only when the employee answers "No" in the inactivity window of the organization.
		// Nothing starts the timer again by itself afterwards: the employee stopped it.
		this.electronService.ipcRenderer.on('device_sleep', () =>
			this._ngZone.run(async () => {
				if (this.start) {
					this._auditLogService.timerAuditLogInfo(`Stop timer with conditions device sleep`);
					await this.toggleStart(false);
				}
			})
		);

		this.electronService.ipcRenderer.on('activity-proof-request', () => {
			this._ngZone.run(() => {
				if (this.start) {
					this._dialog?.close();
					this._isOpenDialog = false;
				}
			});
		});

		this.electronService.ipcRenderer.on('stop_from_inactivity_handler', () => {
			this._ngZone.run(async () => {
				if (this.start) {
					this._auditLogService.timerAuditLogInfo(`Stop timer with from active inactive conditions`);
					await this.toggleStart(false);
				}
			});
		});

		this.electronService.ipcRenderer.on('start_from_inactivity_handler', () => {
			this._ngZone.run(async () => {
				this._auditLogService.timerAuditLogInfo(`Start timer with from active inactive conditions`);
				await this.toggleStart(true, true, false, true);
			});
		});

		this.electronService.ipcRenderer.on('device_wake_up', () =>
			this._ngZone.run(() => {
				if (!this._isOpenDialog) {
					const elBtn: HTMLElement = this.btnDialogOpen.nativeElement;
					elBtn.click();
					this._isOpenDialog = true;
				}
			})
		);

		this.electronService.ipcRenderer.on('timer_status', (event, arg) =>
			this._ngZone.run(async () => {
				await this.getTimerStatus(arg);
			})
		);

		this.electronService.ipcRenderer.on('timer_already_stop', (event, arg) =>
			this._ngZone.run(() => {
				this.loading = false;
			})
		);

		// GARD: "Install" in the update prompt, asked of this window because the settings window is closed.
		this.electronService.ipcRenderer.on('install_update', () => this._ngZone.run(() => this.installUpdate()));

		this.electronService.ipcRenderer.on('logout', (event, arg) =>
			this._ngZone.run(async () => {
				// GARD: an update is not a sign-out (the settings window asks for it this way): see installUpdate.
				if (arg === true) {
					await this.installUpdate();
					return;
				}
				this._isRestartAndUpdate = arg;
				if (this.isExpand) this.expand();
				if (this.start && !this.isRemoteTimer) {
					this._isSpecialLogout = true;
					this.processing$.next(this.processingStatus);
					await this.stopTimer();
				}
				if (!this._isSpecialLogout) {
					this.logout();
				}
			})
		);

		this.electronService.ipcRenderer.on('prepare_activities_screenshot', (event, arg) =>
			this._ngZone.run(async () => {
				await this.takeCaptureAndSendActivities(arg);
			})
		);

		this.electronService.ipcRenderer.on('play_sound', (event, arg) =>
			this._ngZone.run(() =>
				// The file may change: a screenshot sound chosen in the settings (#6715)
				this.sound.play(arg?.soundFile).catch((error) => this._errorHandlerService.handleError(error))
			)
		);

		this.electronService.ipcRenderer.on('show_toast_message', (event, arg) =>
			this._ngZone.run(() => {
				this.showToastMessage({
					type: arg.type,
					message: arg.message
				});
			})
		);

		this.electronService.ipcRenderer.on('expand', (event, arg) =>
			this._ngZone.run(() => {
				this.isExpand$.next(arg);
				this.expandIcon = arg ? 'arrow-left' : 'arrow-right';
			})
		);

		this.electronService.ipcRenderer.on('refresh_today_worked_time', (event, arg) =>
			this._ngZone.run(async () => {
				await this.getTodayTime();
			})
		);

		this.electronService.ipcRenderer.on('offline-handler', (event, isOffline) => {
			this._ngZone.run(() => {
				this._setOffline(isOffline);
				this._loggerService.info('You switched to ' + (isOffline ? 'offline' : 'online') + ' mode now');
				if (!isOffline) {
					this.refreshTimer();
				}
			});
		});

		this.electronService.ipcRenderer.on('count-synced', (event, arg) => {
			this._ngZone.run(() => {
				this._inQueue$.next(arg);
			});
		});

		this.electronService.ipcRenderer.on('latest_screenshots', (event, args) => {
			this._ngZone.run(async () => {
				if (this._isOffline) {
					await this._mappingScreenshots(args);
				}
			});
		});

		this.electronService.ipcRenderer.on('backup-timers-no-synced', (event, args: ISequence[]) => {
			this._ngZone.run(async () => {
				if (this._isLockSyncProcess || this.isRemoteTimer) {
					this._inQueue$.next({
						...this.inQueue,
						inProgress: false
					});
					return;
				} else {
					this._isLockSyncProcess = true;
				}
				this._inQueue$.next({
					...this.inQueue,
					inProgress: true
				});
				console.log('🛠 - Preprocessing sequence');
				const sequenceQueue = new SequenceQueue(
					this.electronService,
					this._errorHandlerService,
					this._store,
					this._timeSlotQueueService,
					this.timeTrackerService,
					this._timeTrackerStatus,
					this._auditLogService
				);
				console.log('⌗', args);
				for (const arg of args) sequenceQueue.enqueue(arg);
				args = []; // empty the array
				console.log('🚀 - Begin processing sequence queue');
				await sequenceQueue.process();
				console.log('🚨 - End processing sequence queue');
				asapScheduler.schedule(async () => {
					try {
						await this.electronService.ipcRenderer.invoke('FINISH_SYNCED_TIMER');
						this._isLockSyncProcess = false;
						if (!this.start) {
							this.refreshTimer();
						} else {
							this.electronService.ipcRenderer.send('check-interrupted-sequences');
						}
						console.log('✅ - Finish synced');
					} catch (error) {
						this._errorHandlerService.handleError(error);
					}
				});
			});
		});

		if (!this._isReady) {
			this.electronService.ipcRenderer.send('time_tracker_ready');
		}

		this.electronService.ipcRenderer.on('remove_idle_time', (event, arg) => {
			this._ngZone.run(async () => {
				try {
					const { tenantId, organizationId } = this._store;

					const timeSlotPayload = {
						timeslotIds: [...new Set(arg.timeslotIds)],
						token: this.token,
						apiHost: this.apiHost,
						tenantId,
						organizationId
					};

					const notification = {
						message: 'Idle time successfully deleted',
						title: this._environment.DESCRIPTION
					};

					console.log('remove_idle_time', arg);

					const isReadyForDeletion = !this._isOffline && timeSlotPayload.timeslotIds.length > 0;

					if (isReadyForDeletion) {
						const apiParams = {
							...arg.timer,
							token: this.token,
							note: this.noteService.note,
							projectId: this.projectSelectorService.selectedId,
							taskId: this.taskSelectorService.selectedId,
							organizationContactId: this.clientSelectorService.selectedId,
							organizationTeamId: this.teamSelectorService.selectedId,
							organizationId,
							tenantId,
							apiHost: this.apiHost
						};

						this._isLockSyncProcess = true;

						if (arg.isWorking) {
							if (this.start) {
								await this.preventDuplicateApiRequest(
									{
										...apiParams,
										...arg.timer
									},
									(payload) => this.timeTrackerService.toggleApiStop(payload)
								);
							}

							const isDeleted = await this.timeTrackerService.deleteTimeSlots(timeSlotPayload);

							if (isDeleted) {
								console.log('SUCCESS: Deleted');
							} else {
								console.warn('WARN: Unexpected error appears.');
							}

							await this.preventDuplicateApiRequest(
								{
									...apiParams,
									startedAt: new Date()
								},
								(payload) => this.timeTrackerService.toggleApiStart(payload)
							);

							await this.getTodayTime(true);
						} else {
							if (this.start) {
								try {
									await this.electronService.ipcRenderer.invoke('STOP_TIMER', {
										quitApp: this.quitApp
									});
									this.start$.next(false);
									await this.preventDuplicateApiRequest(
										{
											...apiParams,
											...arg.timer
										},
										(payload) => this.timeTrackerService.toggleApiStop(payload)
									);
								} catch (error) {
									await this.electronService.ipcRenderer.invoke('MARK_AS_STOPPED_OFFLINE');
								} finally {
									this._startMode = TimerStartMode.STOP;
									this.timeTrackerStore.ignition({
										state: IgnitionState.STOPPED,
										mode: this._startMode
									});
								}
							}
							const isDeleted = await this.timeTrackerService.deleteTimeSlots(timeSlotPayload);
							if (isDeleted) {
								console.log('SUCCESS: Deleted');
							} else {
								console.warn('WARN: Unexpected error appears.');
							}
						}

						this._isLockSyncProcess = false;

						asapScheduler.schedule(async () => {
							const { lastLog: lastTimer } = await this._timeTrackerStatus.status();

							if (this.start && lastTimer) {
								event.sender.send('update_session', lastTimer);
							}

							try {
								const timeSlotId = arg.timer?.timeslotId;

								await this.electronService.ipcRenderer.invoke('UPDATE_SYNCED_TIMER', {
									...arg.timer,
									...(timeSlotId && { timeSlotId }),
									...(lastTimer && { lastTimer })
								});
							} catch (error) {
								this._errorHandlerService.handleError(error);
							}
						});
					} else if (this.start && !arg.isWorking) {
						this._auditLogService.timerAuditLogInfo(`Timer stop from idle time deletion`);
						await this.toggleStart(false);
					}

					if (this._isOffline || isReadyForDeletion) {
						this.refreshTimer();
						this._toastrNotifier.success(notification.message);
						this._nativeNotifier.success(notification.message);
					}
				} catch (error) {
					this._errorHandlerService.handleError(error);
				}
			});
		});

		this.electronService.ipcRenderer.on('update_view', (event, arg) => {
			this._ngZone.run(async () => {
				const idle = arg?.idleDuration ?? 0;
				this._lastTotalWorkedToday$.next(this._lastTotalWorkedToday - idle);
				this._lastTotalWorkedWeek$.next(this._lastTotalWorkedWeek - idle);

				await this.electronService.ipcRenderer.invoke('UPDATE_SYNCED_TIMER', {
					...arg?.timer,
					startedAt: arg?.stoppedAt
				});

				if (this.start) {
					event.sender.send('update_session', arg);
				}
			});
		});

		this.electronService.ipcRenderer.on('auth_success_tray_init', (event, arg) => {
			this._ngZone.run(() => {
				if (!this._isReady) {
					this.electronService.ipcRenderer.send('time_tracker_ready');
				}
			});
		});

		// GARD: the employee has been away from the keyboard and mouse for 15 minutes / is back (IdleBreakWatcher).
		this.electronService.ipcRenderer.on('gard_idle_break', (event, arg) =>
			this._ngZone.run(() => this.onIdleBreak(arg?.since))
		);
		this.electronService.ipcRenderer.on('gard_idle_return', () => this._ngZone.run(() => this.onIdleReturn()));

		this.electronService.ipcRenderer.on('emergency_stop', (event, arg) => {
			this._ngZone.run(async () => {
				console.log('Emergency stop');

				if (this.start) {
					console.log('Emergency stop timer');
					await this.stopTimer(!this.isRemoteTimer, true);
				}
			});
		});

		this.electronService.ipcRenderer.on('clear_store', (event, arg) => {
			this._ngZone.run(async () => {
				await this.getTimerStatus(this.argFromMain);
				this._store.clear();
				localStorage.clear();
				event.sender.send('remove_current_user');
			});
		});

		this.electronService.ipcRenderer.on('interrupted-sequences', (event, args: ISequence[]) =>
			this._ngZone.run(async () => {
				if (this._isLockSyncProcess || this.isRemoteTimer) {
					this._inQueue$.next({
						...this.inQueue,
						inProgress: false
					});
					return;
				} else {
					this._isLockSyncProcess = true;
				}
				this._inQueue$.next({
					...this.inQueue,
					inProgress: true
				});
				console.log('🛠 - Preprocessing sequence');
				const sequenceQueue = new InterruptedSequenceQueue(
					this.electronService,
					this._errorHandlerService,
					this._store,
					this._timeSlotQueueService,
					this.timeTrackerService,
					this._timeTrackerStatus,
					this._auditLogService
				);
				console.log('⌗', args);
				for (const arg of args) sequenceQueue.enqueue(arg);
				args = []; // empty the array
				console.log('🚀 - Begin processing interrupted sequence queue');
				await sequenceQueue.process();
				console.log('🚨 - End processing interrupted sequence queue');
				asapScheduler.schedule(async () => {
					try {
						await this.electronService.ipcRenderer.invoke('FINISH_SYNCED_TIMER');
						this._isLockSyncProcess = false;
						if (!this.start) {
							this.refreshTimer();
						}
						console.log('✅ - Finish synced');
						if (this.inQueue.size > 0) {
							this.electronService.ipcRenderer.send('check-waiting-sequences');
						}
					} catch (error) {
						this._errorHandlerService.handleError(error);
					}
				});
			})
		);

		this.electronService.ipcRenderer.on('sync-screenshot-error', (_, arg: IScreenshotQueue[]) => {
			this._ngZone.run(async () => {
				if (this._isLockSyncScreenshotProcess) {
					this._inScreenshotQueue$.next({
						...this.inScreenshotQueue,
						inProgress: false
					})
					return;
				} else {
					this._isLockSyncScreenshotProcess = true
				}

				this._inScreenshotQueue$.next({
					...this.inScreenshotQueue,
					inProgress: true
				});

				const screenshotQueue = new ScreenshotQueue(
					this.timeTrackerService,
					this._store,
					this._auditLogService,
					this.electronService,
				);

				for (const screenshot of arg) {
					screenshotQueue.enqueue(screenshot);
				}
				await screenshotQueue.process();
				asapScheduler.schedule(async () => {
					try {
						await this.electronService.ipcRenderer.invoke('FINISH_SYNCED_SCREENSHOT');
						this.electronService.ipcRenderer.send('check-screenshot-error-sync');
						this._isLockSyncScreenshotProcess = false;
						console.log('✅ - Finish synced');
					} catch (error) {
						this._isLockSyncScreenshotProcess = false;
						this._errorHandlerService.handleError(error);
					}
				});
			});
		});

		this._languageElectronService.initialize();

		this.electronService.ipcRenderer.on('sleep_remote_lock', (event, state: boolean) => {
			this._ngZone.run(async () => {
				of(state)
					.pipe(
						distinctUntilChange(),
						tap((isPaused: boolean) => (this._remoteSleepLock = isPaused)),
						filter((isPaused: boolean) => !!isPaused && this.start),
						concatMap(async () => {
							this._auditLogService.timerAuditLogInfo(`Timer stop with conditions remote sleep lock`);
							return this.toggleStart(false, false);
						}),
						untilDestroyed(this)
					)
					.subscribe();
			});
		});

		this.electronService.ipcRenderer.on('ready_to_show_renderer', (event, arg) => {
			this._ngZone.run(() => {
				if (!this._isReady) {
					this.electronService.ipcRenderer.send('time_tracker_ready');
				}
			});
		});
	}

	async checkPermission() {
		const permission = await this.electronService.ipcRenderer.invoke('CHECK_MACOS_PERMISSIONS');
		if (permission?.screen === 'granted') {
			return true;
		}
		await this.electronService.ipcRenderer.invoke('SHOW_PERMISSION_CONFIRM');
		return false;
	}

	/*
		Start/Stop Timer
		if val is true, we start the timer
		if val is false, we stop the timer
	 */
	async toggleStart(val: boolean, onClick = true, passed = false, automatic = false) {
		this._auditLogService.timerAuditLogInfo(`User attempted to ${val ? 'start' : 'stop'} the timer${onClick ? ' by clicking the button' : ''}${passed ? ' with pre-granted permissions' : ''}.`);

		if (!val) {
			return this.toggleTimer(false, onClick, passed, automatic);
		}

		// Every start (Start button, tray, remote timer, always-on window) comes through here, and a start and an
		// organization switch never overlap. While the organization is being switched, a timer started now would run with
		// the employee and tokens of the organization being left, and lose its client, project, team and task when the
		// switch lands; so it waits until the new organization is loaded. And from here until the main process has started
		// the timer no switch may begin: the awaits on the way (platform, macOS permission prompt, today's time) would
		// otherwise leave room for one.
		const endTimerStart = this._organizationSwitchService.beginTimerStart();
		if (!endTimerStart) {
			this._auditLogService.timerAuditLogInfo('Timer start refused: the organization is being switched.');
			this._toastrNotifier.warn(
				this._translateService.instant('TIMER_TRACKER.TOASTR.ORGANIZATION_SWITCH_IN_PROGRESS')
			);
			return;
		}
		try {
			await this.toggleTimer(true, onClick, passed, automatic);
		} finally {
			endTimerStart();
		}
	}

	/**
	 * The start or stop itself, once `toggleStart()` has let it go ahead.
	 */
	private async toggleTimer(val: boolean, onClick: boolean, passed: boolean, automatic = false): Promise<void> {
		try {
			const platform = await this.electronService.ipcRenderer.invoke('GET_PLATFORM');
			if (val && onClick && !passed && platform?.os === 'darwin') {
				const allow = await this.checkPermission();
				if (!allow) {
					return;
				}
			}
		} catch (error) {
			this._loggerService.error('Failed to preflight timer start', error);
			return;
		}

		// check that user is authorized to track time. If not, we return.
		if (val && !this.start && !this._passedAllAuthorizations()) return;

		// GARD: a start by the employee never sends a project and a task of two different projects: the task is
		// taken back and the employee picks one of the project. (A timer mirrored from the server, `onClick` false,
		// shows what the server runs.)
		// A start nobody clicked (`automatic`: the new day at midnight, back from inactivity or from sleep, the
		// restart after a failed change) is not refused for it: refusing left the employee working without a
		// timer and with one toast to notice. The task is taken back just the same and the timer starts with the
		// project alone; when the organization requires a task, the check of the required fields below stops it.
		if (val && onClick && !this.start && (await this.timeTrackerFormService.dropTaskOfAnotherProject())) {
			this._toastrNotifier.warn(this._translateService.instant('TIMER_TRACKER.TOASTR.TASK_NOT_OF_PROJECT'));
			if (!automatic) {
				this._auditLogService.timerAuditLogInfo(
					'Timer start refused: the selected task is not a task of the selected project. The task was cleared.'
				);
				return;
			}
			this._auditLogService.timerAuditLogInfo(
				'Automatic timer start: the selected task is not a task of the selected project. The task was cleared, the timer starts without it.'
			);
		}

		if (this.isProcessingEnabled) {
			const message = this._translateService.instant(
				val ? 'TIMER_TRACKER.TOASTR.WAIT_STOPPING' : 'TIMER_TRACKER.TOASTR.WAIT_STARTING'
			);
			this._toastrNotifier.warn(message);
			this._loggerService.debug(message);
			return;
		} else {
			this.isProcessingEnabled = true;
		}
		this.loading = true;

		if (this.timerSubscription) {
			this.timerSubscription.unsubscribe();
		}

		this.timerSubscription = timer(BLOCK_DELAY)
			.pipe(untilDestroyed(this))
			.subscribe(() => {
				this.loading = false;
				this.isProcessingEnabled = false;
				this._loggerService.info('Processing Unlocked');
				this.timerSubscription = null;
			});

		if (!val) {
			console.log('Stop tracking');

			this.timeTrackerStore.ignition({ state: IgnitionState.STOPPING });

			await this.stopTimer(onClick);

			this.refreshTimer();

			this.loading = false;

			return;
		} else {
			console.log('Start tracking');

			this.timeTrackerStore.ignition({ state: IgnitionState.STARTING });

			// check that required inputs are set before we can start timer
			if (this.validationField()) {
				console.log('Validation passed');

				if (!this.start) {
					console.log('Starting timer');
					this._auditLogService.timerAuditLogInfo('Timer validation passed. Starting timer...');
					await this.startTimer(onClick);
				} else {
					console.log('Timer is already running');
					this.loading = false;
					this.isProcessingEnabled = false;
				}

				this.refreshTimer();
			} else {
				this.loading = false;
				this.isProcessingEnabled = false;
				// The task is always required (ALWAYS_REQUIRE_TASK): say so when it is what is missing.
				this._toastrNotifier.error(
					this._translateService.instant(
						this.taskSelectorService.selectedId
							? 'TIMER_TRACKER.TOASTR.VALIDATION_FAILED'
							: 'TIMER_TRACKER.TASK_REQUIRED'
					)
				);
				this._loggerService.error('Error', 'validation failed');
				this.timeTrackerStore.ignition({ state: IgnitionState.STOPPED });
			}
		}
	}

	async setTime({ second }) {
		if (second < this._lastTime) this._lastTime = 0;
		const dt = second - this._lastTime;
		this._lastTotalWorkedToday$.next(this._lastTotalWorkedToday + dt);
		this._lastTotalWorkedWeek$.next(this._lastTotalWorkedWeek + dt);
		this._lastTime = second;
		// GARD: the counter shows the task that runs now; the day and the week above count the whole session.
		this._timeRun$.next(
			moment
				.duration(taskClockSeconds(second, this._taskClockOffset), 'seconds')
				.format('hh:mm:ss', { trim: false })
		);
		if (second % OWN_RUN_BEAT_SECONDS === 0) {
			this.beatOwnRun();
		}
		if (second % 5 === 0) {
			await this._activityWatchViewService.pingActivityWatchServer();
			if (this.lastScreenCapture.createdAt) {
				this.lastScreenCapture$.next({
					...this.lastScreenCapture,
					textTime: moment(this.lastScreenCapture.createdAt).fromNow()
				});
			}
		}
		await this.resetAtMidnight();
	}

	public async startTimer(onClick = true): Promise<void> {
		try {
			this.loading = true;

			// GARD: a run of this computer still going on the server (the timer was restarted while counting) is
			// carried on as its own: time slots and screenshots again, and the selection can be changed. Any other
			// timer running on the server is only mirrored.
			const adopted = !onClick && this._adoptOwnRun;
			this._adoptOwnRun = false;
			if (onClick || adopted) {
				await this.getTodayTime();
				this._startMode = TimerStartMode.MANUAL;
			} else {
				this._startMode = TimerStartMode.REMOTE;
			}

			try {
				this.electronService.ipcRenderer.send('update_tray_start');
			} catch (error) {
				console.log('Error in update_tray_start', error);
			}
			this._auditLogService.timerAuditLogInfo('Starting timer with the following details: ' + JSON.stringify({
				startMode: this._startMode
			}));
			const timer = await this.electronService.ipcRenderer.invoke('START_TIMER', {
				projectId: this.projectSelectorService.selectedId,
				taskId: this.taskSelectorService.selectedId,
				organizationContactId: this.clientSelectorService.selectedId,
				note: this.noteService.note,
				aw: {
					host: this._environment?.AWHost,
					isAw: this._activityWatchViewService.aw
				},
				timeLog: null,
				isRemoteTimer: this.isRemoteTimer,
				organizationTeamId: this.teamSelectorService.selectedId
			});
			this._auditLogService.timerAuditLogInfo(`Timer started successfully with result, ${JSON.stringify(timer)}`);

			this.start$.next(true);

			this.loading = false;

			// update counter
			if (this.isRemoteTimer || adopted) {
				try {
					this.electronService.ipcRenderer.send('update_session', {
						startedAt: this._timeTrackerStatus.remoteTimer.startedAt
					});
				} catch (error) {
					console.log('Error in update_session', error);
				}
			}

			await this._toggle(timer, onClick);

			if (this._startMode === TimerStartMode.MANUAL) {
				console.log('Taking screen capture in startTimer');
				this._auditLogService.timerAuditLogInfo('Taking initial screen capture in startTimer');
				const activities = await this.electronService.ipcRenderer.invoke('COLLECT_ACTIVITIES', {
					quitApp: this.quitApp
				});
				this._auditLogService.timerAuditLogInfo('Collected activities for initial screen capture in startTimer');

				asyncScheduler.schedule(async () => {
					this._auditLogService.timeSlotLogInfo('Starting initial screen capture and sending activities in startTimer...');
					this._loggerService.info('Capturing Screen and Sending Activities Start...', activities);
					await this.takeCaptureAndSendActivities(activities);
					this._auditLogService.timeSlotLogInfo('Finished initial screen capture and sending activities in startTimer');
					this._loggerService.info('Capturing Screen and Sending Activities Done ✔️');
					this.isProcessingEnabled = false;
				}, 1000);
			}

			// GARD: starting the timer leaves the status of the task alone (see the note where `updateTaskStatus` was).

			console.log('Updating Organization Team Employee');
			await this.updateOrganizationTeamEmployee();

			// GARD: the break task is looked up now, so a switch to it also works when the connection is gone later.
			if (this._startMode === TimerStartMode.MANUAL) {
				void this.findBreakTask().catch(() => null);
			}

			this.electronService.ipcRenderer.send('request_permission');

			this.electronService.ipcRenderer.send('start-capture-screen');

			this.timeTrackerStore.ignition({ state: IgnitionState.STARTED, mode: this._startMode });
		} catch (error) {
			this._startMode = TimerStartMode.STOP;
			this.start$.next(false);
			this.timeTrackerStore.ignition({ state: IgnitionState.STOPPED, mode: this._startMode });
			this._errorHandlerService.handleError(error);
		} finally {
			this.loading = false;
			if (this.isRemoteTimer) {
				this.isProcessingEnabled = false;
			}
		}
	}

	public async stopTimer(onClick = true, isEmergency = false): Promise<void> {
		if (!this.start && !isEmergency) {
			console.log('This timer is already stopped');
			return;
		}
		try {
			this.loading = true;

			const config = { quitApp: this.quitApp, isEmergency };

			let timer;

			this.electronService.ipcRenderer.send('stop-capture-screen');

			if (this._startMode === TimerStartMode.MANUAL) {
				console.log('Taking screen capture');
				// Collect activities
				const activities = await this.electronService.ipcRenderer.invoke('COLLECT_ACTIVITIES', config);
				// Stop timer locally and return current state of timer
				console.log('Stopping timer');
				timer = await this.electronService.ipcRenderer.invoke('STOP_TIMER', config);
				// Update tray
				console.log('Updating Tray stop');
				this.electronService.ipcRenderer.send('update_tray_stop');
				// Update view
				this.start$.next(false);
				// Stop loading
				this.loading = false;
				/*
					Start network processing...
				*/
				// Make sure it's not a remote timer
				if (!this.isRemoteTimer) {
					this._loggerService.info('Capturing Screen and Sending Activities Start...', activities);
					// Create time slot and return time slot ID and error
					const { timeSlotId, error } = await this.createTimeSlot(activities);
					// Upload screenshots if available
					asyncScheduler.schedule(async () => {
						// Take Screenshots
						const screenshots = await this.takeScreenCapture(activities);
						//Check there's an error
						if (error) {
							// handle create time slot error
							this.handleCreateTimeSlotError(error, activities, screenshots);
						}
						// Upload screenshots if timeslot and screenshots is available
						if (timeSlotId && screenshots?.length > 0) {
							await this.uploadScreenshots(activities, timeSlotId, screenshots);
							this._loggerService.info('Capturing Screen and Sending Activities Done ✔️');
						}
						this.isProcessingEnabled = false;
					}, 1000);
				}
			} else {
				// Stop timer locally and return current state
				timer = await this.electronService.ipcRenderer.invoke('STOP_TIMER', config);
				// Update tray
				console.log('Updating Tray stop');
				this.electronService.ipcRenderer.send('update_tray_stop');
				// Update view
				this.start$.next(false);
				// Stop loading
				this.loading = false;
			}
			// Stop timer on server
			console.log('Toggling timer');
			await this._toggle(timer, onClick);
			/**
			 * End network processing
			 */

			if (this._startMode === TimerStartMode.MANUAL) {
				this.forgetOwnRun();
			}
			this._startMode = TimerStartMode.STOP;

			if (this._isSpecialLogout) {
				// wait 3 sec and logout
				this.logout();
			}

			if (this.quitApp) {
				console.log('Quitting app from stopTimer after 3 seconds delay');
				asyncScheduler.schedule(() => {
					this.electronService.remote.app.quit();
				}, 3000);
			}
		} catch (error) {
			console.log('[ERROR_STOP_TIMER]', error);
		} finally {
			this._session = null;
			this.loading = false;
			if (this.isRemoteTimer) {
				this.isProcessingEnabled = false;
			}
			this.timeTrackerStore.ignition({ state: IgnitionState.STOPPED, mode: this._startMode });
		}
	}

	/*
	 * Get last running/completed timer status
	 * Get last running/completed timer status
	 * Get last running/completed timer status
	 */
	async getTimerStatus(arg) {
		if (this._isOffline || !arg?.organizationId || !arg?.tenantId) return;
		try {
			this.timerStatus = await this.timeTrackerService.getTimerStatus(arg);
			console.log('Get Last Timer Status:', this.timerStatus);
		} catch (error) {
			console.log('ERROR', error);
		}
	}

	public descriptionChange(e): void {
		if (e) this.errors.note = false;
		this.electronService.ipcRenderer.send('update_project_on', {
			note: this.noteService.note
		});
	}

	public validationField(): boolean {
		const requiredFields = timerRequiredFields(this.userOrganization, {
			project: this.projectSelectorService,
			task: this.taskSelectorService,
			client: this.clientSelectorService,
			note: this.noteService,
			team: this.teamSelectorService
		});
		const selectorValidator = new SelectorValidator(requiredFields);

		return selectorValidator.validateAll();
	}

	public doShoot(): void {
		this.electronService.ipcRenderer.send('screen_shoot');
	}

	public determineScreenshot(screenSize: { width: number; height: number }): { width: number; height: number } {
		const maxDimension = Math.max(screenSize.width, screenSize.height);
		console.log(maxDimension);

		return {
			width: Math.floor(maxDimension * window.devicePixelRatio),
			height: Math.floor(maxDimension * window.devicePixelRatio)
		};
	}

	public async getTodayTime(isForcedSync = false): Promise<void> {
		if (this._isOffline) return;
		try {
			const res = await this.timeTrackerService.getTimeLogs();
			if (res) {
				this.countDuration(res, isForcedSync);
			}
		} catch (error) {
			console.log('ERROR', error);
		}
	}

	public async getLastTimeSlotImage(arg): Promise<void> {
		try {
			const lastTimeSlot: { timeSlotId?: string } = await this.electronService.invoke('GET_LAST_CAPTURE');
			if (this._isOffline) {
				return;
			}

			let res: ITimeSlot | null;
			const fromServer = !lastTimeSlot?.timeSlotId;
			const generation = this._captureGeneration;
			// A capture may land, or the panel be cleared by a deletion, while a server lookup is
			// pending: a result older than what is on screen, or whose generation moved on, is dropped.
			const isStale = () =>
				fromServer && (generation !== this._captureGeneration || this.hasNewerLocalCapture(res));
			if (!fromServer) {
				res = await this.timeTrackerService.getTimeSlot({ timeSlotId: lastTimeSlot.timeSlotId });
				if (!res) {
					// The time slot of the last capture no longer exists (deleted on the server): there is nothing
					// to show for it, and a refresh must not report that as an error. A capture that landed while
					// the lookup was pending (its generation moved on) is newer than the deleted one and stays.
					if (generation === this._captureGeneration) {
						this.clearLastScreenCapture();
					}
					return;
				}
			} else {
				// A fresh install has no local capture yet, but the server may still hold this employee's
				// screenshots (taken before the reinstall or on another machine): show the latest ones
				// instead of an empty panel until the first local capture lands (#8348).
				try {
					res = await this.getRemoteLastTimeSlot();
				} catch (error) {
					// Best effort: a failed lookup must not raise an error toast on a fresh install; the next call retries.
					this._loggerService.warn(`WARN: last screenshots lookup failed: ${error?.message ?? error}`);
					return;
				}
			}
			if (fromServer && (!res || isStale())) {
				return;
			}

			const { screenshots = [] } = res || {};
			if (screenshots && screenshots.length > 0) {
				const [lastCaptureScreen] = screenshots;
				if (fromServer) {
					// Fetch the thumbnail before touching the screen or the local storage: a capture
					// landing during that await keeps both, so staleness is checked again afterwards.
					const thumbnail = await this._imageViewerService.getBase64ImageFromUrl(lastCaptureScreen.thumbUrl);
					if (isStale()) {
						return;
					}
					this.lastScreenCapture$.next(lastCaptureScreen);
					await this.localImage(thumbnail, lastCaptureScreen.fullUrl, lastCaptureScreen.recordedAt);
				} else {
					this.lastScreenCapture$.next(lastCaptureScreen);
					await this.localImage(lastCaptureScreen);
				}
				this.screenshots$.next(screenshots);
				this.lastTimeSlot = res;
			}
			if (this.lastScreenCapture?.recordedAt) {
				this.lastScreenCapture$.next({
					...this.lastScreenCapture,
					textTime: moment(this.lastScreenCapture.recordedAt).fromNow()
				});
			} else {
				this.updateImageUrl();
			}
		} catch (error) {
			this._errorHandlerService.handleError(error);
		}
	}

	/**
	 * Whether the screenshot currently on screen is more recent than the newest one of `timeSlot`.
	 */
	private hasNewerLocalCapture(timeSlot: ITimeSlot): boolean {
		const local = this.lastScreenCapture?.recordedAt;
		const remote = timeSlot.screenshots?.[0]?.recordedAt;
		return !!local && !!remote && new Date(local).getTime() > new Date(remote).getTime();
	}

	/**
	 * Forgets the screenshot on screen and the cached server lookup, e.g. after that screenshot was
	 * deleted, so the next getLastTimeSlotImage() starts from a blank panel.
	 */
	private clearLastScreenCapture(): void {
		this._captureGeneration++;
		this._remoteLastTimeSlot$ = null;
		this.lastTimeSlot = null;
		this.screenshots$.next([]);
		this.lastScreenCapture$.next({});
		localStorage.removeItem('lastScreenCapture');
	}

	/**
	 * Looks the latest time slot with screenshots up on the server, once per session: the answer only
	 * changes once a local capture exists, and from then on getLastTimeSlotImage() no longer asks.
	 */
	private getRemoteLastTimeSlot(): Promise<ITimeSlot | null> {
		if (!this._remoteLastTimeSlot$) {
			this._remoteLastTimeSlot$ = this.timeTrackerService.getLatestTimeSlotWithScreenshots().catch((error) => {
				// Let the next call try again instead of caching the failure.
				this._remoteLastTimeSlot$ = null;
				throw error;
			});
		}
		return this._remoteLastTimeSlot$;
	}

	public async localImage(
		img: { thumbUrl?: string; recordedAt?: string | Date; fullUrl?: string } | string,
		originalBase64Image?: string,
		recordedAt?: string | Date
	): Promise<void> {
		try {
			// Determine the fullUrl, prioritizing originalBase64Image if provided
			const fullUrl = originalBase64Image || (typeof img === 'object' ? img.fullUrl : undefined);

			// Fetch the thumbnail or use the image string directly if img is a string
			const thumbUrl =
				typeof img === 'object' && img.thumbUrl
					? await this._imageViewerService.getBase64ImageFromUrl(img.thumbUrl)
					: typeof img === 'string'
						? img
						: undefined;

			// Set timestamp, preferring recordedAt if available
			const timestamp =
				typeof img === 'object' && img.recordedAt
					? new Date(img.recordedAt)
					: recordedAt
						? new Date(recordedAt)
						: new Date();

			if (fullUrl && thumbUrl) {
				const screenCaptureData = {
					fullUrl,
					thumbUrl,
					textTime: moment(timestamp).fromNow(),
					createdAt: timestamp,
					recordedAt: timestamp
				};

				localStorage.setItem('lastScreenCapture', JSON.stringify(screenCaptureData));
			} else {
				this._loggerService.warn('WARN: Invalid image data: missing fullUrl or thumbUrl.');
			}
		} catch (error) {
			this._loggerService.error('ERROR: Storing image:', error.message);
		}
	}

	public updateImageUrl(e?: string): void {
		let localLastScreenCapture: any = localStorage.getItem('lastScreenCapture');
		if (localLastScreenCapture) {
			localLastScreenCapture = JSON.parse(localLastScreenCapture);
			this.lastScreenCapture$.next({
				...localLastScreenCapture
			});
		}
		if (e) {
			console.log('image error', e);
			this.lastScreenCapture$.next({});
		}
	}

	public async setTimerDetails(): Promise<void> {
		try {
			let res: any;
			if (!this._isOffline) {
				try {
					res = await this.timeTrackerService.getUserDetail();
					// GARD: the server's answer for the token is the user. It used to be stored only when the store
					// had no organization yet, so a user of another account, once in the store, stayed there.
					const stored = this._store.user;
					if (
						res?.employee?.organization &&
						userMatchesToken(res, this._store.token) &&
						(!stored?.employee?.organization ||
							stored.id !== res.id ||
							stored.employee.id !== res.employee.id)
					) {
						this._store.user = res;
					}
				} catch (apiError) {
					console.log('WARN: setTimerDetails API Error:', apiError, 'Falling back to local store...');
					res = this._store.user;
				}
			} else {
				res = this._store.user;
			}

			if (res && res.employee && res.employee.organization) {
				this.userData = res;
				if (res.role && res.role.rolePermissions) {
					this._store.userRolePermissions = res.role.rolePermissions;
					this.userPermission = res.role.rolePermissions
						.map((permission) => (permission.enabled ? permission.permission : null))
						.filter((permission) => !!permission);
					this._permissions$.next(this.userPermission);
				}
				if (res.employee.reWeeklyLimit) {
					this._weeklyLimit$.next(res.employee.reWeeklyLimit);
				}
				this.userOrganization$.next(res.employee.organization);
				let isAllowScreenCapture = true;
				const employee = res.employee;
				if ('allowScreenshotCapture' in employee || 'allowScreenshotCapture' in employee.organization) {
					isAllowScreenCapture =
						employee.allowScreenshotCapture === true &&
						employee.organization.allowScreenshotCapture === true;
				}
				this.electronService.ipcRenderer.send('update_timer_auth_config', {
					activityProofDuration: res.employee.organization.activityProofDuration,
					inactivityTimeLimit: res.employee.organization.inactivityTimeLimit,
					allowTrackInactivity: res.employee.organization.allowTrackInactivity,
					isRemoveIdleTime: res.employee.organization.isRemoveIdleTime,
					allowScreenshotCapture: isAllowScreenCapture
				});
				const enforced = res.employee.organization.enforced;
				const settings = {
					timer: { updatePeriod: res.employee.organization.screenshotFrequency },
					trackOnPcSleep: res.employee.organization.trackOnSleep,
					randomScreenshotTime: res.employee.organization.randomScreenshot
				};
				this.electronService.ipcRenderer.send('update_app_setting', {
					values: {
						enforced,
						...(enforced && settings)
					}
				});
				this.isTrackingEnabled =
					typeof res.employee.isTrackingEnabled !== 'undefined' ? res.employee.isTrackingEnabled : true;
				this.electronService.ipcRenderer.send(this.isTrackingEnabled ? 'show_ao' : 'hide_ao');
			}
		} catch (error) {
			console.log('[User Error]: ', error);
		}
	}

	public showImage(): void {
		if (!this.screenshots.length) {
			const message = 'Attempted to open an empty image gallery.';
			this._toastrNotifier.warn(message);
			this._loggerService.warn(`WARN: ${message}`);
			return;
		}

		this.electronService.ipcRenderer.send('show_image', {
			screenshots: this.screenshots,
			timeSlotId: !this._isOffline ? this.lastTimeSlot?.id : null
		});
	}

	public open(dialog: TemplateRef<any>, option): void {
		this.dialogRequest$.next({ dialog, option });
	}

	async deleteTimeSlot(): Promise<void> {
		this._isOffline
			? await this.electronService.ipcRenderer.invoke('DELETE_TIME_SLOT', this.screenshots[0].id)
			: await this._deleteSyncedTimeslot();
	}

	async removeInvalidTimeLog(arg) {
		try {
			await this.getTimerStatus(arg);
			console.log('this is time status', this.timerStatus);
			if (this.timerStatus.running) {
				await this.preventDuplicateApiRequest(arg, (payload) => this.timeTrackerService.toggleApiStop(payload));
			}
		} catch (error) {
			console.log('error get last status timer');
		}
	}

	public openSetting(): void {
		this.electronService.ipcRenderer.send('open_setting_window');
	}

	public expand(): void {
		this.isCollapse$.next(this.isExpand);
		this.electronService.ipcRenderer.send('expand', !this.isExpand);
	}

	public async getScreenshot(arg: IScreenshotRequest, isThumb: boolean | null = false): Promise<IScreenshotResult[]> {
		try {
			let thumbSize: { width: number; height: number } = this.determineScreenshot(arg.screenSize);

			if (isThumb)
				thumbSize = {
					width: 320,
					height: 240
				};
			this._auditLogService.screenshotLogInfo(`Attempting to capture screenshot with thumbnail size ${thumbSize.width}x${thumbSize.height}...`);
			const sources = await this.electronService.desktopCapturer.getSources({
				types: ['screen'],
				thumbnailSize: thumbSize
			});
			this._auditLogService.screenshotLogInfo(`Captured ${sources.length} screenshot(s) with thumbnail size ${thumbSize.width}x${thumbSize.height}.`);

			sources.forEach((source) => {
				this._loggerService.info('screenshot_res::', JSON.stringify(source));
			});

			if (!arg.activeWindow) {
				return [];
			}

			const activeOnly = this.appSetting?.monitor?.captured === 'active-only';
			const matched = activeOnly
				? sources.filter((source) => source.display_id === arg.activeWindow.id.toString())
				: sources;

			// `display_id` is empty on some Linux setups (X11 as well as Wayland), so the active monitor
			// can never be matched and "active-only" silently produced no screenshot at all (#7771).
			// Only trust the filter when it actually matched. Otherwise still capture ONE monitor, never
			// every monitor the user chose not to capture: the source at the active display's index
			// (best guess, desktopCapturer lists screens in display order), else the first one.
			const fallback = sources[arg.activeWindow.index ?? 0] ?? sources[0];
			const selected = activeOnly && matched.length === 0 ? (fallback ? [fallback] : []) : matched;

			const screens: IScreenshotResult[] = selected.map((source) => ({
				img: source.thumbnail.toPNG(),
				name: source.name,
				id: source.display_id
			}));

			// this._loggerService.info('screenshot data::', JSON.stringify(screens));

			return screens;
		} catch (error) {
			this._auditLogService.screenshotLogError(`Failed to capture screenshot. ${error.message}`);
			this._errorHandlerService.handleError(error);
			return [];
		}
	}

	public async takeScreenCapture(arg: { displays: IScreenshotResult[] } & IScreenshotRequest): Promise<IScreenshotResult[]> {
		let HighResolutionScreenshots: IScreenshotResult[] = [];
		let lowResolutionScreenshots: IScreenshotResult[] = [];

		// Issue #9872: no image is taken, with any capture engine (Wayland's included), unless the main process says the
		// organization and the employee both allow it.
		if (arg?.allowScreenshotCapture !== true) {
			this._loggerService.info('Screen capture is not allowed: no screenshot taken');
			return HighResolutionScreenshots;
		}

		try {
			this._loggerService.info('Take screen capture');
			if (!arg.displays) {
				const isWayland = await this.electronService.ipcRenderer.invoke('GET_IS_WAYLAND');
				if (isWayland) {
					this._loggerService.info('Wayland detected, using WebRTC screen capture');
					let frames = await this._screenCaptureService.takeScreenshot({ resetScreen: false });
					// Respect the "active-only" monitor setting, same as getScreenshot().
					// display_id can be empty on Wayland/PipeWire — only trust the filter
					// when it actually matches, otherwise keep all captured frames.
					if (this.appSetting?.monitor?.captured === 'active-only' && arg.activeWindow) {
						const filtered = frames.filter(
							(frame) => frame.display_id && frame.display_id === arg.activeWindow.id.toString()
						);
						if (filtered.length > 0) {
							frames = filtered;
						}
					}
					HighResolutionScreenshots = frames.map((frame) => ({
						img: Buffer.from(frame.screenshot.replace(/^data:image\/\w+;base64,/, ''), 'base64'),
						name: frame.name,
						id: frame.display_id
					}));
					lowResolutionScreenshots = frames.map((frame) => ({
						img: Buffer.from(frame.thumbnail.replace(/^data:image\/\w+;base64,/, ''), 'base64'),
						name: frame.name,
						id: frame.display_id
					}));
				} else {
					HighResolutionScreenshots = await this.getScreenshot(arg, false);
					lowResolutionScreenshots = await this.getScreenshot(arg, true);
				}
			} else {
				HighResolutionScreenshots = arg.displays;
			}

			// A display that could not be captured comes back as an empty image: never upload it.
			const skipEmpty = (screen: IScreenshotResult) =>
				this._loggerService.info(`Skipping display "${screen?.name}": its capture is empty`);
			HighResolutionScreenshots = withoutEmptyImages(HighResolutionScreenshots, skipEmpty);
			lowResolutionScreenshots = withoutEmptyImages(lowResolutionScreenshots);

			this._loggerService.info('Update timer last capture');
			this.handleLastCapture(HighResolutionScreenshots);

			// notify
			this._loggerService.info('Notify screen capture to user');
			this.screenshotNotify(arg, lowResolutionScreenshots);

			return HighResolutionScreenshots;
		} catch (error) {
			this._loggerService.error('Error on screenshot', error);
		}
	}

	public checkSendActivitiesValidationFail(arg) {
		this._loggerService.info('sendActivities');

		if (this.isRemoteTimer) {
			this._loggerService.info('isRemoteTimer exit from sendActivities');
			return true;
		}

		if (!arg) {
			this._loggerService.info('No data available to send from sendActivities');
			return true;
		}

		return false;
	}

	public async handleLastCapture(screenshots: any[]) {
		if (!this._isOffline && screenshots.length > 0) {
			this._captureGeneration++;
			/* Converting the screenshot image to a base64 string. */
			const original = `data:image/png;base64, ${this.buffToB64(screenshots[0])}`;

			/* Compressing the image to 320x200 */
			const compressed = await compressImage(original, 320, 200);

			/*  Saving compressed image to the local storage. */
			await this.localImage(compressed, original);

			/* Update image waiting for server response*/
			this.updateImageUrl(null);

			/* Adding the last screen capture to the screenshots array. */
			this.screenshots$.next([...this.screenshots, this.lastScreenCapture]);
		}
	}

	public async uploadScreenshots(arg, timeSlotId: string, screenshots: IScreenshotResult[]) {
		this._loggerService.info('Upload screenshot to TimeSlot api');
		this._auditLogService.screenshotLogInfo(`Uploading ${screenshots.length} images screenshots for captured activities to time slot ID: ${timeSlotId}...`);
		try {
			await Promise.all(
				screenshots.map(async (img) => {
					return await this.uploadsScreenshot(arg, img, timeSlotId);
				})
			);
		} catch (error) {
			this._auditLogService.screenshotLogError(`Failed to upload screenshots for captured activities. ${error.message}`);
			console.log('ERROR', error);
		}

		this._loggerService.info('Get last time slot image');
		await this.getLastTimeSlotImage({
			...arg,
			token: this.token,
			apiHost: this.apiHost,
			timeSlotId
		});
	}

	private handleCreateTimeSlotError(error: any, arg, screenshots) {
		const paramActivity = this.buildParamActivity(arg);
		this._loggerService.error('Error sending to API timeslot:', error);

		try {
			this.electronService.ipcRenderer.send('failed_synced_timeslot', {
				params: {
					...paramActivity,
					b64Imgs: screenshots.map((img) => ({
						b64img: this.buffToB64(img),
						fileName: this.fileNameFormat(img)
					}))
				}
			});
		} catch (e) {
			this._loggerService.error('Failed to send failed_synced_timeslot event', e);
		}
	}

	private buildParamActivity(arg: any) {
		const { user, organizationId, tenantId } = this._store;
		const {
			employeeId,
			projectId,
			duration,
			keyboard,
			mouse,
			system: overall,
			startedAt,
			activities,
			timeLogId,
			organizationContactId
		} = arg ?? {};

		return {
			employeeId: employeeId ?? user?.employee?.id,
			projectId: projectId ?? null,
			duration: duration ?? 0,
			keyboard: keyboard ?? 0,
			mouse: mouse ?? 0,
			overall: overall ?? null,
			startedAt: startedAt ?? null,
			activities: activities ?? [],
			timeLogId: timeLogId ?? null,
			organizationId: arg?.organizationId ?? organizationId,
			tenantId: arg?.tenantId ?? tenantId,
			organizationContactId: organizationContactId ?? null
		};
	}

	public async createTimeSlot(arg): Promise<{ timeSlotId: string; error: any }> {
		try {
			this._loggerService.info('Build Param Activity');
			const paramActivity = this.buildParamActivity(arg);
			this._loggerService.info('Create Time Slot');
			this._auditLogService.timeSlotLogInfo('Creating time slot for captured activities...');
			const { timeLogs, id: timeSlotId } = (await this.timeTrackerService.pushToTimeSlot(
				paramActivity
			)) as ITimeSlotTimeLogs;
			if (!timeSlotId) {
				this._auditLogService.timeSlotLogError(`Failed to create time slot for captured activities, no time slot ID returned from server.`);
			} else {
				this._auditLogService.timeSlotLogInfo('Time slot created successfully for captured activities.');
			}

			if (!timeLogs?.length) {
				// Stop process if there is no time logs associate to activity result.
				this._loggerService.error('[@SendActivities]', 'No time logs');
				this._auditLogService.timeSlotLogError('No time logs found for captured activities. Aborting time slot creation process.');
				return null;
			}
			this._loggerService.info('Post Create activities');
			this.electronService.ipcRenderer.send('return_time_slot', {
				timerId: arg.timerId,
				timeSlotId,
				quitApp: arg.quitApp,
				timeLogs: timeLogs
			});

			this.electronService.ipcRenderer.send('remove_aw_local_data');

			this.electronService.ipcRenderer.send('remove_wakatime_local_data', {
				idsWakatime: arg.idsWakatime
			});

			this._loggerService.info('Sending create-synced-interval event...');
			this.electronService.ipcRenderer.send('create-synced-interval', {
				...paramActivity,
				remoteId: timeSlotId,
				b64Imgs: []
			});

			return { timeSlotId, error: null };
		} catch (error) {
			this._auditLogService.timeSlotLogError(`Failed to create time slot for captured activities. ${error.message}`);
			return { timeSlotId: null, error };
		}
	}

	public async takeCaptureAndSendActivities(activities) {
		// Check validations
		if (this.isRemoteTimer) return;
		// Create time slot and return time slot ID
		const { timeSlotId, error } = await this.createTimeSlot(activities);
		// Take Screenshots
		this._auditLogService.screenshotLogInfo('Taking screen capture for captured activities...');
		const screenshots = await this.takeScreenCapture(activities);
		this._auditLogService.screenshotLogInfo(`Screen capture ${screenshots?.length > 0 ? 'succeeded' : 'failed'} for captured activities.`);
		// Check if error
		if (error) {
			// handle create time slot error
			this.handleCreateTimeSlotError(error, activities, screenshots);
		}
		// Upload screenshots if available
		if (timeSlotId && screenshots?.length > 0) {
			this._auditLogService.screenshotLogInfo('Uploading screenshots for captured activities...');
			await this.uploadScreenshots(activities, timeSlotId, screenshots);
		}
	}

	public screenshotNotify(arg, imgs: any[]): void {
		if (imgs.length > 0) {
			const img: any = imgs[0];
			img.img = this.buffToB64(img);
			this.electronService.ipcRenderer.send('show_screenshot_notif_window', img);
		}
	}

	public async uploadsScreenshot(arg: IScreenshotUploadContext, imgs: IScreenshotResult, timeSlotId: string): Promise<Object> {
		const b64img = this.buffToB64(imgs);
		const fileName = this.fileNameFormat(imgs);
		try {
			const resImg = await this.timeTrackerService.uploadImages(
				{ ...arg, timeSlotId },
				{
					b64Img: b64img,
					fileName: fileName
				}
			);
			if (resImg?.id && resImg?.thumbUrl) {
				this._auditLogService.screenshotLogInfo(`Screenshot uploaded successfully for time slot ID: ${timeSlotId}. Screenshot ID: ${resImg.id}`);
			} else {
				this._auditLogService.screenshotLogError(`Failed to upload screenshot for time slot ID: ${timeSlotId}. Invalid response from server. ${JSON.stringify(resImg)}`);
				this.electronService.ipcRenderer.send('failed_upload_screenshot', {
					timeSlotId,
					imagePath: b64img,
					recordedAt: new Date()
				});
			}
			return resImg;
		} catch (error) {
			this._auditLogService.screenshotLogError(`Failed to upload screenshot for time slot ID: ${timeSlotId}. ${typeof error?.message === 'string' ? error.message : JSON.stringify(error?.message ?? error)}`);
			this._loggerService.error(error);
			this.electronService.ipcRenderer.send('failed_upload_screenshot', {
				timeSlotId,
				imagePath: b64img,
				recordedAt: new Date()
			});
		}
	}

	convertToSlug(text: string) {
		return text
			.toString()
			.toLowerCase()
			.replace(/\s+/g, '-') // Replace spaces with -
			.replace(/\-\-+/g, '-') // Replace multiple - with single -
			.replace(/^-+/, '') // Trim - from start of text
			.replace(/-+$/, ''); // Trim - from end of text
	}

	buffToB64(imgs: IScreenshotResult): string {
		const bufferImg: Buffer = Buffer.isBuffer(imgs.img) ? imgs.img : Buffer.from(imgs.img);
		const b64img = bufferImg.toString('base64');
		return b64img;
	}

	fileNameFormat(imgs: IScreenshotResult): string {
		const fileName = `screenshot-${moment().format('YYYYMMDDHHmmss')}-${imgs.name}.png`;
		return this.convertToSlug(fileName);
	}

	public refreshTimer(): void {
		console.log('refresh timer');
		this.loading = true;
		try {
			this._isRefresh$.next(true);
			this.electronService.ipcRenderer.send('refresh-timer');
		} catch (err) {
			console.log('Error', err);
		} finally {
			this.loading = false;
		}
	}

	public checkOnlineStatus(): boolean {
		if (navigator.onLine) {
			return true;
		} else {
			return false;
		}
	}

	public showToastMessage({ message, type }: { message: string; type: string }): void {
		if (type === 'warning') {
			this._toastrNotifier.warn(message);
			return;
		}
		this._toastrNotifier.error(message);
	}

	public toggle(event: boolean) {
		this._isOffline$.next(this._isOffline);
	}

	/**
	 * It takes a date and returns a string
	 * @param {Date} date - The date to humanize
	 * @returns A string
	 */

	public humanize(date: Date): string {
		return moment(date).fromNow();
	}

	public selectOrganization(organization: IOrganization) {
		console.log('Organization', organization);
	}

	public noLimit(value: number): boolean {
		return value === Infinity;
	}

	public logout(): void {
		this.logout$.next();
	}

	private async afterLogout(): Promise<void> {
		this._isSpecialLogout = false;

		if (this._isRestartAndUpdate) {
			this.electronService.ipcRenderer.send('restart_and_update');
		} else {
			this.electronService.ipcRenderer.send('navigate_to_login');
			await this.router.navigate(['/auth/login']);
		}

		localStorage.clear();
		this.cdr.markForCheck();
	}

	/**
	 * GARD: installs the downloaded update. A running timer is stopped first, the regular way (its time log is
	 * closed on the server, or kept in the local database when the server cannot be reached), then the application
	 * restarts into the installer. The employee stays signed in and nothing local is removed: after the restart only
	 * Start is needed. This used to work only with the settings window open, and it signed the employee out.
	 */
	private async installUpdate(): Promise<void> {
		try {
			if (this.start) {
				this._auditLogService.timerAuditLogInfo('Stopping the timer before the update is installed');
				// A timer mirrored from another device is only stopped here, not on the server.
				await this.stopTimer(!this.isRemoteTimer);
				// The last time slot and its screenshot are sent a moment after the stop.
				await new Promise((resolve) => setTimeout(resolve, INSTALL_AFTER_STOP_DELAY));
			}
		} catch (error) {
			this._loggerService.error('The timer could not be stopped before the update', error);
		}
		this.electronService.ipcRenderer.send('restart_and_update');
	}

	public async restart(callback?: Function): Promise<any> {
		// If the timer is running as a viewer, no need to restart
		if (this.isRemoteTimer) {
			return;
		}

		// Lock restart process
		this._isLockSyncProcess = true;

		try {
			this._auditLogService.timerAuditLogInfo(`Initiating timer restart with callback: ${!!callback}...`);
			return await lastValueFrom(
				from(this.toggleStart(false)).pipe(
					concatMap(async () => {
						// Cancel the BLOCK_DELAY auto-unblock timer immediately so it
						// cannot fire and clear isProcessingEnabled mid-callback.
						// isProcessingEnabled intentionally stays true here — it keeps
						// the guard up while the (potentially long) callback runs.
						this._cancelBlockDelayTimer();
						return callback ? await callback() : null;
					}),
					delay(200), // Brief pause between stop→start for IPC/OS settling
					concatMap(async (callbackResult) => {
						// Full lock release immediately before re-starting: clears
						// isProcessingEnabled and loading so toggleStart(true) sees a
						// clean state with no interleaving window.
						this._resetProcessingLock();
						this._auditLogService.timerAuditLogInfo('Restarting timer after callback execution...');
						await this.toggleStart(true, true, false, true); // Restart process (nobody clicked: automatic)
						return callbackResult; // Return the callback result
					}),
					untilDestroyed(this)
				)
			);
		} catch (error) {
			// Force stop timer on error
			try {
				if (this.stopTimer) {
					await this.stopTimer(!this.isRemoteTimer, true);
				}
			} catch (stopError) {
				this._loggerService?.error('Error in force stopping the timer', stopError);
			}
		} finally {
			// Unlock restart process
			this._isLockSyncProcess = false;
		}
	}

	public async updateOrganizationTeamEmployee(): Promise<void> {
		try {
			if (!this.selectedTask || !this.selectedTeam || !this.hasActiveTaskPermissions) {
				return;
			}
			const organizationTeamId = this.teamSelectorService.selectedId;
			const { tenantId, organizationId, user } = this._store;
			const { id: employeeId } = user.employee;
			// GARD: the server takes the id of the employee's membership of the team, not of the employee (it answered
			// 403 to every start with a team chosen for an admin or a manager of the team). An employee who is not a
			// member of the team has no task to set there: nothing is asked.
			const membership = membershipOf(this.selectedTeam, employeeId);
			if (!membership?.id) {
				return;
			}
			const activeTaskId = this.taskSelectorService.selectedId;
			const payload = {
				activeTaskId,
				tenantId,
				organizationId,
				organizationTeamId
			};
			await this.timeTrackerService.updateOrganizationTeamEmployee(membership.id, payload);
		} catch (error) {
			this._loggerService.error(error);
		}
	}

	// GARD: `updateTaskStatus()` was here. Every start of the timer, and every "Apply" of the change dialog, set
	// the task to "in-progress". That reopened tasks a manager had closed (they came back to the list of open
	// tasks), and overwrote a team's own statuses ("Do sprawdzenia"). The status of a task belongs to whoever
	// manages the tasks, in the browser: the timer only counts time and never changes it.

	public get processingStatus() {
		if (this._isSpecialLogout) {
			return { state: this._isSpecialLogout, message: 'TIMER_TRACKER.LOADING.LOGOUT_IN_PROGRESS' };
		}

		if (this.quitApp) {
			return { state: this.quitApp, message: 'TIMER_TRACKER.LOADING.SHUTTING_DOWN' };
		}

		return { state: false, message: this._translateService.instant('TIMER_TRACKER.LOADING.PLEASE_HOLD') };
	}

	private async preventDuplicateApiRequest<T, U>(payload: T, callback: (payload: T) => Promise<U>): Promise<U> {
		return lastValueFrom(of(payload).pipe(distinctUntilChange(), concatMap(callback), untilDestroyed(this)));
	}

	private async silentRestart<S, T, U>(session?: {
		callback?: (options?: T) => Promise<U>;
		params?: S;
		/**
		 * GARD: the moment the change counts from, in the past (the switch to the break: the last moment the
		 * employee was at the computer). The old time log ends there and the new one starts there. Without it: now.
		 */
		at?: Date;
	}): Promise<{ result: U | void; params: S; current: ITimeLog; previous: ITimeLog }> {
		// GARD: never a project and a task of two different projects; nothing is sent, the timer runs on as it was.
		await this.timeTrackerFormService.whenSelectionKnown();
		if (!this.timeTrackerFormService.isTaskOfProject) {
			throw new Error('The selected task is not a task of the selected project');
		}

		const timer = await this.electronService.ipcRenderer.invoke('CURRENT_TIMER');
		// `undefined` on a computer with no synced time slot yet (a new installation, its first minutes): the
		// organization and tenant are then the ones the timer works for.
		const interval = await this.electronService.ipcRenderer.invoke('LAST_SYNCED_INTERVAL');
		// No interval is synced yet in the first minutes of a timer: the running log's own choice stands in for it
		// (reading the missing interval used to throw, and a task change right after a start broke the timer).
		const params = {
			organizationId: interval?.organizationId ?? this._store.organizationId,
			tenantId: interval?.tenantId ?? this._store.tenantId,
			// what the running timer was started with, not what an older time slot had
			organizationContactId: timer?.organizationContactId ?? interval?.organizationContactId,
			projectId: timer?.projectId ?? interval?.projectId,
			taskId: timer?.taskId,
			organizationTeamId: timer?.organizationTeamId,
			description: timer?.description,
			version: timer?.version,
			startedAt: timer?.startedAt,
			stoppedAt: new Date(),
			...(session?.params && { ...session.params })
		};
		// Never before the start of the time log being ended (a log started while the employee was already away,
		// as the one of the new day at midnight): that log then ends a second after it started.
		let at: Date | null = null;
		if (session?.at) {
			const earliest = moment(timer.startedAt).add(1, 'second');
			at = moment.min(moment(), moment.max(moment(session.at), earliest)).toDate();
			params.stoppedAt = at;
		}

		let previous = null;
		let result: U | void;
		// GARD: until when the activity of this computer is on the server (see `sendTimeSlotOfEndingLog`)
		let slotSentUntil: Date | null = null;

		if (this.start) {
			// Before the stop: the server files a time slot under the newest time log, which is still the ending one.
			slotSentUntil = await this.sendTimeSlotOfEndingLog();
			previous = await this.preventDuplicateApiRequest(params, (payload) =>
				this.timeTrackerService.toggleApiStop(payload)
			);
		}

		// Check if the callback is provided and call it
		if (session?.callback) {
			result = await session?.callback();
		}

		const newParams = {
			...params,
			description: this.noteService.note,
			taskId: this.taskSelectorService.selectedId,
			projectId: this.projectSelectorService.selectedId,
			organizationTeamId: this.teamSelectorService.selectedId,
			organizationContactId: this.clientSelectorService.selectedId,
			startedAt: at ?? new Date(),
			timerId: timer?.id
		};

		let current: ITimeLog;
		try {
			try {
				current = (await this.preventDuplicateApiRequest(newParams, (payload) =>
					this.timeTrackerService.toggleApiStart(payload)
				)) as ITimeLog;
			} catch (error) {
				// One more try: the old log is stopped already, a hiccup must not leave the employee without a timer.
				console.warn('[RESTART] the start failed, trying once more', error);
				current = (await this.preventDuplicateApiRequest({ ...newParams, startedAt: at ?? new Date() }, (payload) =>
					this.timeTrackerService.toggleApiStart(payload)
				)) as ITimeLog;
			}
		} catch (error) {
			// The old time log is stopped and no new one runs: told apart from "nothing changed" (`onRestartFailed`).
			if (previous && error && typeof error === 'object') {
				(error as { timerStoppedOnServer?: boolean }).timerStoppedOnServer = true;
			}
			throw error;
		}

		// The new time log runs. What follows only brings this computer up to date: a failure there is logged, it
		// does not undo the change.
		this.noteOwnRun(current?.id);
		try {
			await this.getTodayTime(true);

			await this.electronService.ipcRenderer.invoke('UPDATE_SELECTOR', {
				...newParams,
				// The next time slot counts from where the one just sent ended, also when the new log starts in the
				// past (the break): the minutes in between are not sent twice.
				...(slotSentUntil && { timeSlotStartedAt: slotSentUntil })
			});

			await this.updateOrganizationTeamEmployee();
		} catch (error) {
			console.error('[RESTART] the timer was restarted, but the follow-up failed', error);
		}
		// Return the result of the callback (or void if no callback was provided)
		return { current, previous, result, params };
	}

	/**
	 * GARD: sends the time slot (the activity counted since the last one) of the time log a change is about to end.
	 *
	 * The server shows a time log in its lists and reports only when at least one time slot is filed under it, and it
	 * files a slot under the newest time log of the employee. A change of the running timer used to send no slot:
	 * the log that ended had one only if the start, a ten-minute tick or the stop happened to fall inside it. Two
	 * changes within ten minutes left the log in between on the server with no slot, and so in no list and no
	 * report (14.12.2026: "Test Timer B" 11:20:15–11:22:13 and "Przerwa" 11:22:13–11:22:59). The activity counted
	 * up to the change was dropped as well, because the next slot counts from the change.
	 *
	 * No screenshot is taken here (the stop and the ten-minute tick take theirs). Never throws: a slot that cannot
	 * be sent goes to the queue of failed slots, as on a tick, and the change goes on.
	 *
	 * @returns the moment the slot ends, or `null` when none was collected.
	 */
	private async sendTimeSlotOfEndingLog(): Promise<Date | null> {
		try {
			if (this.isRemoteTimer) {
				return null;
			}
			const activities = await this.electronService.ipcRenderer.invoke('COLLECT_ACTIVITIES', { quitApp: false });
			if (!activities) {
				return null;
			}
			// `null`: the server filed the slot under no time log (said in the log by `createTimeSlot`)
			const sent = await this.createTimeSlot(activities);
			if (sent?.error) {
				this.handleCreateTimeSlotError(sent.error, activities, []);
			}
			const until = moment(activities.startedAt ?? undefined);
			return until.isValid() ? until.toDate() : new Date();
		} catch (error) {
			console.error('[RESTART] the time slot of the ending time log was not sent', error);
			return null;
		}
	}

	/**
	 * After a change of the running timer (`silentRestart`): the counter in the window goes on from where it was,
	 * and the main process is told the time log that runs now.
	 */
	private carryOnSession(
		session: moment.Moment | undefined,
		sessionLog: { current: ITimeLog; previous: ITimeLog; params: unknown }
	): void {
		if (!sessionLog.previous) {
			return;
		}
		const { current, previous, params } = sessionLog;
		const sessionStartedAt = moment(current.startedAt);
		const { stoppedAt, startedAt } = previous;

		// Calculate idle time since last stop
		const idle = sessionStartedAt.diff(moment(stoppedAt), 'seconds', true);
		console.log('[RESTART IDLE]', idle);

		if (session) {
			// Update the session start time by adding idle time
			this._session = session.add(idle, 'seconds');
		} else {
			// Initialize the session start time based on idle time
			this._session = moment(startedAt).add(idle, 'seconds');
		}

		this.isProcessingEnabled = false;

		// GARD: the counter in the window starts again for the new task (display only: the session, the time
		// logs and the totals of the day and the week are counted as before).
		this._taskClockOffset = taskClockOffset(this._session, current.startedAt);
		this._timeRun$?.next(
			moment
				.duration(taskClockSeconds(this._lastTime, this._taskClockOffset), 'seconds')
				.format('hh:mm:ss', { trim: false })
		);

		asapScheduler.schedule(async () => {
			const lastTimer = {
				...current,
				startedAt: this._session.toISOString()
			};
			// Send updated session data via Electron IPC
			this.electronService.ipcRenderer.send('update_session', lastTimer);

			try {
				await this.electronService.ipcRenderer.invoke('UPDATE_SYNCED_TIMER', {
					lastTimer,
					...(params as any)
				});
			} catch (error) {
				this._errorHandlerService.handleError(error);
			}
		});
	}

	/**
	 * GARD: the break task of the employee: an open task of theirs called "Przerwa" (see `break-task.ts`). Asked
	 * from the server when there is a connection, and noted; without a connection the one noted last.
	 */
	private async findBreakTask(): Promise<IBreakTask | null> {
		const { organizationId, tenantId, user, statuses } = this._store;
		const employeeId = user?.employee?.id;
		if (!employeeId) {
			return null;
		}
		if (!this._isOffline) {
			try {
				const { items } = await this.timeTrackerService.getPaginatedTasks({
					organizationId,
					tenantId,
					employeeId,
					searchTerm: BREAK_TASK_TITLE,
					take: 50,
					skip: 1
				});
				const task = pickBreakTask(withoutClosedTasks(items, statuses), this.projectSelectorService.selectedId);
				rememberBreakTask(employeeId, task);
				return task;
			} catch (error) {
				this._loggerService.error('The break task could not be read from the server', error);
			}
		}
		return recallBreakTask(employeeId);
	}

	/**
	 * GARD (decision of the owners, 2026-12-14): the employee has been away from the keyboard and mouse for 15
	 * minutes (a dark or locked screen and a sleep of the computer count). The running timer is switched to the
	 * employee's task "Przerwa", project and task together, without stopping: the time log of the work ends at
	 * `since`, the last moment the employee was at the computer, and the one of the break starts there.
	 *
	 * - No task "Przerwa": nothing changes, the timer counts on with what it runs with, and the employee is told
	 *   to add one when they are back.
	 * - No connection, or the change did not go through: the timer is stopped and started again the regular way
	 *   with the break (as after a failed "Apply"); without a connection it runs offline and its time is uploaded
	 *   later. The break then counts from this moment, not from `since`.
	 * - A timer mirrored from another device, a stopped timer and a timer already on the break are left alone.
	 *
	 * Nothing switches back: the employee picks the task in the change dialog (see `onIdleReturn`).
	 */
	private async onIdleBreak(since?: string): Promise<void> {
		if (!this.start || this.isRemoteTimer || this._switchingToBreak) {
			return;
		}
		this._switchingToBreak = true;
		try {
			const task = await this.findBreakTask();
			if (!this.start || this.isRemoteTimer) {
				return;
			}
			// (a break task without a project cannot be started where the organization requires a project)
			if (!task || (!task.projectId && this.userOrganization?.requireProject)) {
				this._breakTaskMissing = true;
				this._auditLogService.timerAuditLogInfo('Away for long, but the employee has no task "Przerwa": nothing changed');
				return;
			}
			this._breakTaskMissing = false;
			if (this.taskSelectorService.selectedId === task.id) {
				return; // on the break already
			}
			const at = since && moment(since).isValid() ? moment(since).toDate() : new Date();
			const before = this.timeTrackerFormService.getState();
			const sameProject = (task.projectId ?? '') === (before.projectId ?? '');
			// The client, the team and the note stay where the organization requires them (a start without them
			// would be refused, and the timer must not stop here); else they go with the project left.
			const organization = this.userOrganization;
			const data: ITimeTrackerFormState = {
				clientId: sameProject || organization?.requireClient ? before.clientId : '',
				teamId: sameProject || isTeamRequired(organization) ? before.teamId : '',
				projectId: task.projectId ?? '',
				taskId: task.id,
				note: organization?.requireDescription ? before.note : ''
			};
			this._auditLogService.timerAuditLogInfo(
				`Away since ${moment(at).format()}: switching the timer to the task "Przerwa" (${task.id})`
			);
			const countedFrom = await this.switchRunningTimerTo(data, at);
			if (countedFrom) {
				this._breakSince = countedFrom;
			} else if (!this.start) {
				this.tellTimerStopped(this._translateService.instant('TIMER_TRACKER.TOASTR.CHANGE_FAILED_STOPPED'));
			}
		} catch (error) {
			this._loggerService.error('The switch to the break failed', error);
		} finally {
			this._switchingToBreak = false;
		}
	}

	/**
	 * GARD: switches the running timer to another selection with nobody clicking.
	 *
	 * @returns the moment the new selection counts from, `null` when the timer does not run with it.
	 */
	private async switchRunningTimerTo(data: ITimeTrackerFormState, at: Date): Promise<Date | null> {
		let serverStopped = false;
		if (!this._isOffline) {
			this.isProcessingEnabled = true;
			const before = this.timeTrackerFormService.getState();
			try {
				this.timeTrackerFormService.setState(data);
				const session: moment.Moment = this._session?.clone();
				const sessionLog = await this.silentRestart({ at });
				this.carryOnSession(session, sessionLog);
				this.isProcessingEnabled = false;
				// An open change dialog closes on RESTARTED (what it showed is not what runs any more).
				this.timeTrackerStore.ignition({ state: IgnitionState.RESTARTED });
				this.timeTrackerStore.ignition({ state: IgnitionState.STARTED });
				return moment(sessionLog.current?.startedAt ?? at).toDate();
			} catch (error) {
				serverStopped = (error as { timerStoppedOnServer?: boolean })?.timerStoppedOnServer === true;
				this._loggerService.error('The change to the break did not go through, starting the timer again', error);
				if (!serverStopped) {
					this.timeTrackerFormService.setState(before); // the stop below is the stop of what ran
				}
			}
		}
		// The regular way: stop (nothing is sent when the server has stopped the log already) and start.
		this._resetProcessingLock();
		await this.toggleStart(false, !serverStopped);
		this.timeTrackerFormService.setState(data);
		await this.startAutomatically();
		return this.start ? new Date() : null;
	}

	/**
	 * GARD: the employee is back at the computer after a long time away. Nothing is switched: the employee is told
	 * what the timer counts, in the window and by a system notification, and picks the task to go back to work.
	 */
	private onIdleReturn(): void {
		if (this._breakTaskMissing) {
			this._breakTaskMissing = false;
			if (this.start && !this.isRemoteTimer) {
				this.tell(this._translateService.instant('TIMER_TRACKER.TOASTR.BREAK_TASK_MISSING'));
			}
		}
		const since = this._breakSince;
		this._breakSince = null;
		if (since && this.start && !this.isRemoteTimer) {
			this.tell(
				this._translateService.instant('TIMER_TRACKER.TOASTR.BREAK_COUNTED', { time: moment(since).format('HH:mm') })
			);
		}
	}

	/**
	 * GARD: "Apply" in the change dialog failed.
	 *
	 * - Nothing was stopped on the server (refused before sending, or the stop failed): the timer runs on with what
	 *   it ran with, the selection goes back to it, and the dialog can be applied again.
	 * - The old time log was stopped but the new one could not be started: the server runs no timer. The counter
	 *   here must not go on as if it did (it used to, and that time was lost; when the connection came back the
	 *   status check put the OLD selection back and stopped). So the timer is stopped here, with nothing sent (the
	 *   server stopped already), and started again the regular way with the NEW selection: with a connection that
	 *   is a new time log, without one the timer runs offline and its time is uploaded later, as after any start
	 *   without a connection.
	 */
	private async onRestartFailed(error: unknown, before: ITimeTrackerFormState): Promise<void> {
		const stoppedOnServer = (error as { timerStoppedOnServer?: boolean })?.timerStoppedOnServer === true;
		this.isProcessingEnabled = false;
		this._loggerService.error('Restart of the timer with a new selection failed', error);
		this._auditLogService.timerAuditLogInfo(
			`Change of the running timer failed (${stoppedOnServer ? 'old time log stopped, new one not started' : 'nothing changed'}): ${
				(error as Error)?.message ?? error
			}`
		);
		if (!stoppedOnServer) {
			this.timeTrackerFormService.setState(before);
			this.timeTrackerStore.ignition({ state: IgnitionState.STARTED });
			this._toastrNotifier.error(this._translateService.instant('TIMER_TRACKER.TOASTR.CHANGE_FAILED'));
			return;
		}
		try {
			this._resetProcessingLock();
			await this.toggleStart(false, false); // here only: the server has stopped the log already
			await this.startAutomatically();
		} catch (restartError) {
			this._loggerService.error('The timer could not be started again after a failed change', restartError);
		}
		if (this.start) {
			this._auditLogService.timerAuditLogInfo('Timer started again with the new selection after the failed change');
			this._toastrNotifier.warn(this._translateService.instant('TIMER_TRACKER.TOASTR.CHANGE_RESTARTED'));
		} else {
			this._toastrNotifier.error(this._translateService.instant('TIMER_TRACKER.TOASTR.CHANGE_FAILED_STOPPED'));
		}
	}

	/**
	 * GARD: a start nobody clicked, right after a stop: the lock the stop holds for a while (`BLOCK_DELAY`) is let
	 * go first, as `restart()` does, otherwise the start is refused with "please wait".
	 */
	private async startAutomatically(): Promise<void> {
		this._cancelBlockDelayTimer();
		await new Promise((resolve) => setTimeout(resolve, 200));
		this._resetProcessingLock();
		await this.toggleStart(true, true, false, true);
	}

	/** GARD: says that the timer is stopped, in the window and as a system notification (the window may be hidden). */
	private tellTimerStopped(message: string): void {
		this.tell(message);
	}

	/** GARD: a message in the window and as a system notification (the window may be hidden). */
	private tell(message: string): void {
		this._toastrNotifier.warn(message);
		try {
			this.electronService.ipcRenderer.send('notify', { message, text: this._environment?.DESCRIPTION });
		} catch (error) {
			this._loggerService.error('The notification could not be shown', error);
		}
	}

	/** GARD: the run of this computer noted in the storage of the window, `null` without one. */
	private get ownRun(): IOwnRun | null {
		try {
			const run = JSON.parse(localStorage.getItem(OWN_RUN_KEY) ?? 'null');
			return run?.timeLogId && Number.isFinite(run.aliveAt) ? run : null;
		} catch {
			return null;
		}
	}

	/** GARD: this computer started the time log with this id (a start or a change by the employee). */
	private noteOwnRun(timeLogId: string | undefined): void {
		if (!timeLogId) {
			return;
		}
		try {
			localStorage.setItem(OWN_RUN_KEY, JSON.stringify({ timeLogId, aliveAt: Date.now() }));
		} catch {
			// no storage: the run is then mirrored after a restart, as before
		}
	}

	/** GARD: the timer still counts its own run. */
	private beatOwnRun(): void {
		const run = this.ownRun;
		if (run && this.start && !this.isRemoteTimer) {
			this.noteOwnRun(run.timeLogId);
		}
	}

	private forgetOwnRun(): void {
		try {
			localStorage.removeItem(OWN_RUN_KEY);
		} catch {
			// nothing to forget
		}
	}

	/**
	 * GARD: the server runs a timer and this computer does not. When the running time log is the one this computer
	 * started (the timer was restarted by an update, crashed, or Windows was shut down while it counted):
	 * - away for a short time: the run is carried on as this computer's own (`'adopt'`): the next start is not a
	 *   mirrored one, so time slots and screenshots go on and the selection can be changed;
	 * - away for longer: nobody counted that time. The log is closed on the server at the last moment the timer
	 *   was known to count, and the timer stays stopped (`'closed'`), with a message.
	 * Any other running log (the web timer, another computer) is mirrored as before (`'mirror'`).
	 */
	private async takeOverOwnRun(remoteTimer: IRemoteTimer): Promise<'adopt' | 'closed' | 'mirror'> {
		this._adoptOwnRun = false;
		const run = this.ownRun;
		const lastLog: any = remoteTimer?.lastLog;
		if (!run || !lastLog?.id || String(lastLog.id) !== String(run.timeLogId)) {
			return 'mirror';
		}
		if (Date.now() - run.aliveAt <= OWN_RUN_TAKEOVER_LIMIT) {
			this._auditLogService.timerAuditLogInfo(`Carrying on the run of this computer (time log ${run.timeLogId})`);
			this._adoptOwnRun = true;
			return 'adopt';
		}
		if (this._closingOwnRun) {
			return 'closed';
		}
		this._closingOwnRun = true;
		try {
			const stoppedAt = new Date(run.aliveAt);
			this._auditLogService.timerAuditLogInfo(
				`Closing the abandoned run of this computer (time log ${run.timeLogId}) at ${stoppedAt.toISOString()}`
			);
			await this.timeTrackerService.toggleApiStop({
				organizationId: this._store.organizationId,
				tenantId: this._store.tenantId,
				organizationContactId: lastLog.organizationContactId,
				organizationTeamId: lastLog.organizationTeamId,
				projectId: lastLog.projectId,
				taskId: lastLog.taskId,
				description: lastLog.description,
				version: lastLog.version,
				startedAt: lastLog.startedAt,
				stoppedAt
			});
			this.forgetOwnRun();
			this.tellTimerStopped(
				this._translateService.instant('TIMER_TRACKER.TOASTR.RUN_CLOSED_AFTER_BREAK', {
					time: moment(stoppedAt).format('HH:mm')
				})
			);
		} catch (error) {
			// Not closed (no connection): the note stays and the next status check tries again.
			this._loggerService.error('The abandoned run could not be closed', error);
		} finally {
			this._closingOwnRun = false;
		}
		return 'closed';
	}

	public tabs$ = new BehaviorSubject<NbRouteTab[]>([
		{
			title: this._translateService.instant('MENU.TASKS'),
			route: ['/', 'time-tracker', 'tasks'],
			activeLinkOptions: { exact: false },
			disabled: this._isOffline
		},
		{
			title: this._translateService.instant('TIMER_TRACKER.MENU.SESSIONS'),
			route: ['/', 'time-tracker', 'sessions-list'],
			activeLinkOptions: { exact: false },
		},
		{
			title: this._translateService.instant('TIMER_TRACKER.MENU.DAILY_RECAP'),
			route: ['/', 'time-tracker', 'daily'],
			activeLinkOptions: { exact: false },
			disabled: this._isOffline
		},
		{
			title: this._translateService.instant('TIMER_TRACKER.MENU.WEEKLY_RECAP'),
			route: ['/', 'time-tracker', 'weekly'],
			disabled: this._isOffline
		},
		{
			title: this._translateService.instant('TIMER_TRACKER.MENU.MONTHLY_RECAP'),
			route: ['/', 'time-tracker', 'monthly'],
			disabled: this._isOffline
		}
	]);

	private checkPendingInstallations(): void {
		this._actions.dispatch(PendingInstallationActions.checkAndShowDialog());
	}
}
