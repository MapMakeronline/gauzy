# GARD: builds "Timer GARD" (our fork of the Ever Gauzy desktop timer) for Windows x64, straight from this
# checkout, so that an installer can always be traced back to one commit of the branch gard/timer.
#
# Run in PowerShell from anywhere (NOT Git Bash: nx needs the Windows shell):
#   powershell -ExecutionPolicy Bypass -File .scripts\gard\build-timer-gard.ps1
#       -NoInstaller     only the unpacked application (win-unpacked), no NSIS installer: faster
#       -Run             start the built application when the build is done
#       -RunOnly         start what is already built, build nothing
#       -AllowDirty      build although the working tree has uncommitted changes (the build is then marked "dirty")
#       -NodeDir <dir>   folder with node.exe to put first on PATH (package.json asks for node 26)
#       -LogFile <file>  where the build output goes (default: %TEMP%\build-timer-gard.log)
#
# Output, in dist\apps\desktop-timer-packages\:
#   timer-gard-x64-<version>.exe            the installer (per user, no administrator needed, not signed)
#   timer-gard-x64-<version>.exe.blockmap   for differential updates
#   latest-x64.yml                          the update file installed timers ask for
#   timer-gard-build-info.json              version, release tag, commit, whether the tree was dirty
#   win-unpacked\                           the application without an installer
# The three first files are what a GitHub release tagged timer-gard-v<version> must carry, see RELEASE.md here.
#
# The version is set in ONE place: "version" in apps\desktop-timer\src\package.json. Raise it for every release,
# otherwise installed timers do not see the new build as newer.
#
# What this script takes care of:
#  1. node_modules: this checkout needs them. Either `yarn bootstrap` here, or link them from a checkout that
#     has them: .scripts\gard\link-node-modules.ps1 -Source <that checkout>.
#  2. yarn: when missing it is enabled through corepack in %APPDATA%\npm (no administrator needed).
#  3. "Could not find any Visual Studio installation to use": `yarn run` adds hundreds of npm_package_*
#     variables (package.json has ~900 scripts), the environment block grows past 65 535 bytes and node-gyp's
#     PowerShell lookup of Visual Studio fails on it. The PowerShell module VSSetup (Microsoft) is what node-gyp
#     tries first, and with it nothing is compiled. Also needed: Visual Studio Build Tools 2022 with
#     "Desktop development with C++", and Python 3.
#  4. The update channel: installed timers ask for latest-x64.yml (desktop-lib update-strategy), while
#     electron-builder writes latest.yml unless the channel is stamped into package.json before the build.
#  5. It never runs `build:desktop-timer:windows`: that script does `npm config set cache .cache`, which
#     changes the npm cache of the whole user account and breaks other projects.
#  6. apps\desktop-timer\src\package.json is a tracked file the build rewrites (names, protocol, channel).
#     It is put back as it was, so the tree stays clean and nothing of the build is committed by accident.

param(
	[string]$LogFile = (Join-Path $env:TEMP 'build-timer-gard.log'),
	[string]$NodeDir = '',
	[switch]$NoInstaller,
	[switch]$Run,
	[switch]$RunOnly,
	[switch]$AllowDirty
)

$ErrorActionPreference = 'Stop'

$RepoRoot = (Resolve-Path (Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\..')).Path
Set-Location $RepoRoot

$packageJson = Join-Path $RepoRoot 'apps\desktop-timer\src\package.json'
$packDir = Join-Path $RepoRoot 'dist\apps\desktop-timer-packages'
$electronVersion = '44.9.3' # the version the build:desktop-timer:* scripts of package.json pack with

function Start-TimerGard {
	$asar = Join-Path $packDir 'win-unpacked\resources\app.asar'
	if (-not (Test-Path $asar)) { throw "Nothing built yet: $asar" }
	# Electron must start as a windowed application, not as node.
	Remove-Item Env:ELECTRON_RUN_AS_NODE -ErrorAction SilentlyContinue
	Remove-Item Env:NODE_OPTIONS -ErrorAction SilentlyContinue
	# The packed "Timer GARD.exe" is not signed, and Windows Smart App Control refuses unsigned programs. The
	# signed electron.exe of node_modules runs the same application archive, so that is what is started here.
	$electron = Join-Path $RepoRoot 'node_modules\electron\dist\electron.exe'
	if (Test-Path $electron) {
		Start-Process -FilePath $electron -ArgumentList "`"$asar`""
	} else {
		Start-Process -FilePath (Join-Path $packDir 'win-unpacked\Timer GARD.exe')
	}
	Write-Host 'Timer GARD started (its data: %APPDATA%\timer-gard).'
}

if ($RunOnly) { Start-TimerGard; return }

# --- 1. tools ---
if (-not (Test-Path (Join-Path $RepoRoot 'node_modules'))) {
	throw "No node_modules in $RepoRoot. Run yarn bootstrap, or .scripts\gard\link-node-modules.ps1 -Source <checkout with node_modules>."
}
if ($NodeDir) {
	if (-not (Test-Path (Join-Path $NodeDir 'node.exe'))) { throw "No node.exe in $NodeDir" }
	$env:PATH = "$NodeDir;$env:PATH"
}
if (-not (Get-Command yarn -ErrorAction SilentlyContinue)) {
	Write-Host 'yarn not found: enabling it through corepack in %APPDATA%\npm'
	corepack enable --install-directory (Join-Path $env:APPDATA 'npm')
	if (-not (Get-Command yarn -ErrorAction SilentlyContinue)) { throw 'Could not enable yarn (corepack enable).' }
}
if (-not (Get-Module -ListAvailable -Name VSSetup)) {
	Write-Host 'PowerShell module VSSetup not found: installing it for the current user'
	[Net.ServicePointManager]::SecurityProtocol = [Net.SecurityProtocolType]::Tls12
	Install-PackageProvider -Name NuGet -MinimumVersion 2.8.5.201 -Scope CurrentUser -Force | Out-Null
	Install-Module VSSetup -Scope CurrentUser -Force -Confirm:$false
}
if (-not (Get-VSSetupInstance | Where-Object { $_.InstallationVersion.Major -ge 17 })) {
	throw 'Visual Studio (Build Tools) 2022 or newer not found. Install: winget install Microsoft.VisualStudio.2022.BuildTools (workload VCTools).'
}

# --- 2. what is being built ---
$commit = (git rev-parse HEAD).Trim()
$branch = (git rev-parse --abbrev-ref HEAD).Trim()
$dirty = [bool](git status --porcelain --untracked-files=no)
if ($dirty -and -not $AllowDirty) {
	throw 'The working tree has uncommitted changes: an installer built now could not be rebuilt from a commit. Commit them, or pass -AllowDirty for a test build.'
}
$originalPackageJson = [IO.File]::ReadAllBytes($packageJson)
$version = (Get-Content $packageJson -Raw | ConvertFrom-Json).version
$tag = "timer-gard-v$version"
Write-Host "Timer GARD $version, commit $commit ($branch)$(if ($dirty) { ' + uncommitted changes' })"

# --- 3. build settings ---
# The names, the application id, the repository of the releases, the release tag prefix, the language and
# the server of a new install are the defaults of .scripts\env.ts. Only what differs from a developer build
# is set here: the addresses, and no telemetry of the upstream project.
$env:API_BASE_URL = 'https://czas-api.biurogard.com'
$env:GAUZY_CLOUD_APP = 'https://czas.biurogard.com/#'
$env:CLIENT_BASE_URL = 'https://czas.biurogard.com'
$env:SENTRY_DSN = ''
$env:NODE_OPTIONS = '--max-old-space-size=12288'
$env:NODE_ENV = 'production'
$env:YARN_IGNORE_ENGINES = 'true'

function Invoke-Step([string]$Name, [string]$Command) {
	Write-Host "-> $Name"
	Add-Content -Path $LogFile -Value "=== ${Name}: $Command"
	cmd /c "$Command >> `"$LogFile`" 2>&1"
	$code = $LASTEXITCODE
	Add-Content -Path $LogFile -Value "EXIT $Name $code"
	if ($code -ne 0) { throw "$Name failed ($code): see the end of $LogFile" }
}

# --- 4. build ---
Set-Content -Path $LogFile -Value "Timer GARD $version $commit $(Get-Date -Format s)"
Write-Host "Building (log: $LogFile). This takes from a few minutes to more than half an hour."
try {
	# The update channel first: the application build copies package.json into dist, and electron-builder
	# reads that copy.
	Invoke-Step 'update channel' 'yarn run pack --desktop=desktop-timer --arch=x64 --platform=win32'
	Invoke-Step 'application' 'yarn run build:desktop-timer'
	Invoke-Step 'update channel check' 'node .scripts/electron-package-utils/assert-publish-channel.js --project dist/apps/desktop-timer --arch x64'

	# A file of an older version left here would be easy to upload by mistake.
	if (Test-Path $packDir) {
		Get-ChildItem $packDir -File | Where-Object { $_.Name -match '^(latest.*\.yml|timer-gard-.*)$' } | Remove-Item -Force
	}
	$target = if ($NoInstaller) { '--dir' } else { '' }
	# electron-builder is started through .scripts\gard\electron-builder-no-exec.js: the installer step of
	# electron-builder runs an unsigned helper program to write the uninstaller out, and a computer with Smart
	# App Control refuses to start it ("spawn UNKNOWN"). The wrapper makes electron-builder read the uninstaller
	# out of the helper instead (its own code path for macOS); Smart App Control stays on.
	Invoke-Step 'package' "node .scripts/gard/electron-builder-no-exec.js -c.electronVersion=$electronVersion -c.extraMetadata.author.name=Ever build --windows --x64 $target --publish=never --project dist/apps/desktop-timer"
} finally {
	# The build rewrote the tracked package.json: put it back byte for byte.
	[IO.File]::WriteAllBytes($packageJson, $originalPackageJson)
}

# --- 5. check and describe the result ---
$info = [ordered]@{
	name      = 'Timer GARD'
	version   = $version
	tag       = $tag
	commit    = $commit
	branch    = $branch
	dirty     = $dirty
	builtAt   = (Get-Date).ToUniversalTime().ToString('s') + 'Z'
	installer = $null
}
if (-not $NoInstaller) {
	$installer = Join-Path $packDir "timer-gard-x64-$version.exe"
	$updateFile = Join-Path $packDir 'latest-x64.yml'
	foreach ($file in $installer, "$installer.blockmap", $updateFile) {
		if (-not (Test-Path $file)) { throw "The build did not produce $file" }
	}
	if (-not (Select-String -Path $updateFile -Pattern ("version: " + [regex]::Escape($version)) -Quiet)) {
		throw "$updateFile does not describe version $version"
	}
	$info.installer = [ordered]@{
		file   = Split-Path $installer -Leaf
		sha256 = (Get-FileHash $installer -Algorithm SHA256).Hash.ToLower()
	}
}
$info | ConvertTo-Json | Set-Content -Path (Join-Path $packDir 'timer-gard-build-info.json') -Encoding utf8

Write-Host "Build OK: $packDir"
if (-not $NoInstaller) {
	Write-Host "Release files: timer-gard-x64-$version.exe, timer-gard-x64-$version.exe.blockmap, latest-x64.yml"
	Write-Host "Release tag:   $tag  (steps: .scripts\gard\RELEASE.md)"
}
if ($dirty) { Write-Warning 'Built from a tree with uncommitted changes: do not release this build.' }

if ($Run) { Start-TimerGard }
