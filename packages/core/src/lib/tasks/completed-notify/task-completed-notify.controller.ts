import { Controller, Get, UseGuards } from '@nestjs/common';
import { ApiOperation, ApiTags } from '@nestjs/swagger';
import { IPhoneNotificationSetup } from '@gauzy/contracts';
import { TenantPermissionGuard } from '../../shared/guards';
import { TaskCompletedNotifyService } from './task-completed-notify.service';

/** The signed-in employee's phone channel for task notifications. */
@ApiTags('TaskCompletedNotify')
@UseGuards(TenantPermissionGuard)
@Controller('/task-notifications')
export class TaskCompletedNotifyController {
	constructor(private readonly notifier: TaskCompletedNotifyService) {}

	@ApiOperation({ summary: 'How the signed-in employee subscribes to task notifications on their phone (ntfy).' })
	@Get('/phone')
	phone(): IPhoneNotificationSetup {
		return this.notifier.phoneSetup();
	}
}
