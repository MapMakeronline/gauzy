#!/usr/bin/env node
/**
 * GARD: electron-builder for a Windows computer that refuses to run unsigned programs (Smart App Control,
 * WDAC, AppLocker).
 *
 * To put the uninstaller into an NSIS installer, electron-builder first builds a helper installer and RUNS it,
 * so that it writes the uninstaller out. The helper is unsigned (GARD has no code signing certificate), such a
 * computer refuses to start it, and the build ends with "spawn UNKNOWN" (Code Integrity event 3077).
 *
 * electron-builder already knows how to take the uninstaller out of the helper by reading the file, without
 * running it: it does so on macOS 10.15+, where 32-bit Wine cannot run. This script switches that same code path
 * on for Windows and then starts the regular electron-builder command line. Nothing unsigned is executed and no
 * protection of Windows is switched off or bypassed.
 *
 * Usage: node .scripts/gard/electron-builder-no-exec.js <the arguments of electron-builder>
 */
if (process.platform === 'win32') {
	const macosVersion = require('app-builder-lib/out/util/macosVersion');
	if (typeof macosVersion.isMacOsCatalina !== 'function') {
		throw new Error('electron-builder changed: app-builder-lib/out/util/macosVersion has no isMacOsCatalina.');
	}
	macosVersion.isMacOsCatalina = () => true;
}
require('electron-builder/cli.js');
