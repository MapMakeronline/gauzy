import { env } from '../../env';
import { IPackage } from '../interfaces/i-package';
import { BasePackager } from './base-packager';

export class DesktopTimerPackager extends BasePackager {
	public prepare(pkg: IPackage): IPackage {
		pkg.name = env.DESKTOP_TIMER_APP_NAME || pkg.name;
		pkg.productName = env.DESKTOP_TIMER_APP_DESCRIPTION || pkg.productName;
		pkg.description = env.DESKTOP_TIMER_APP_DESCRIPTION || pkg.description;
		pkg.homepage = env.COMPANY_SITE_LINK || pkg.homepage;
		pkg.build.appId = env.DESKTOP_TIMER_APP_ID || pkg.build.appId;
		pkg.build.productName =
			env.DESKTOP_TIMER_APP_DESCRIPTION || pkg.build.productName;
		pkg.build.linux.executableName =
			env.DESKTOP_TIMER_APP_NAME || pkg.build.linux.executableName;
		// Publish to the releases repository the app looks for updates in (DESKTOP_TIMER_APP_REPO_*), not to the one
		// written in package.json: both must be the same, or published updates would never reach the app.
		pkg.build.publish = (pkg.build.publish ?? []).map((publish) =>
			publish.provider === 'github'
				? {
						...publish,
						owner: env.DESKTOP_TIMER_APP_REPO_OWNER || publish.owner,
						repo: env.DESKTOP_TIMER_APP_REPO_NAME || publish.repo
					}
				: publish
		);
		const protocol = env.DESKTOP_TIMER_APP_PROTOCOL || 'gauzy-timer';
		return this.registerProtocol(pkg, protocol);
	}
}
