# GARD: builds the Windows installer of "Timer GARD" (Ever Gauzy desktop timer, our fork).
#
# The timer talks to our Gauzy API out of the box and updates only from the releases of
# MapMakeronline/gauzy (see DESKTOP_TIMER_APP_* in .scripts/env.ts). The web addresses below are
# build-time settings: the API the build points at and the web app the timer's links open.
#
# Run from the repository root in PowerShell (not Git Bash: nx needs the Windows shell):
#   powershell -ExecutionPolicy Bypass -File .scripts\gard\build-timer-gard.ps1
# The installer lands in dist\apps\desktop-timer-packages\.

$ErrorActionPreference = 'Stop'

$env:API_BASE_URL = 'https://czas-api.biurogard.com'
$env:GAUZY_CLOUD_APP = 'https://czas.biurogard.com/#'
$env:CLIENT_BASE_URL = 'https://czas.biurogard.com'
$env:SENTRY_DSN = ''

$env:DESKTOP_TIMER_APP_NAME = 'timer-gard'
$env:DESKTOP_TIMER_APP_DESCRIPTION = 'Timer GARD'
$env:DESKTOP_TIMER_APP_ID = 'com.biurogard.timer'
$env:DESKTOP_TIMER_APP_REPO_OWNER = 'MapMakeronline'
$env:DESKTOP_TIMER_APP_REPO_NAME = 'gauzy'

yarn run build:desktop-timer:windows
if ($LASTEXITCODE -ne 0) { throw "Build failed ($LASTEXITCODE)" }
