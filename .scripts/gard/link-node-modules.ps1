# GARD: gives a checkout of this repository a node_modules tree WITHOUT a second `yarn install`
# (the install takes over an hour and several GB on Windows).
#
# The Timer GARD installer must be built from the commit that is on GitHub (branch gard/timer), not from
# another working copy the changes were carried to by hand. This script makes that possible: it links
# the dependencies of a checkout that already ran `yarn bootstrap` (-Source) into this one (-Target).
#
#   powershell -ExecutionPolicy Bypass -File .scripts\gard\link-node-modules.ps1 -Source C:\path\to\installed\checkout
#
# What it creates in -Target (all of it is git-ignored, nothing is copied, no admin rights needed):
#   node_modules\<package>            junction to the same folder in -Source
#   node_modules\@scope               junction to the same folder in -Source
#   node_modules\@gauzy\<workspace>   junction to the workspace folder of THIS checkout. That is the point:
#                                     with one junction for the whole node_modules, @gauzy/* would resolve
#                                     to the sources of the OTHER checkout and the build would mix two trees.
#   <workspace>\node_modules          junction to the same folder in -Source (packages yarn did not hoist)
#
# The two checkouts must have the same dependencies: the script stops when package.json dependency
# sections or yarn.lock differ (pass -Force to link anyway). Run it again after `yarn install` in -Source.

param(
	[Parameter(Mandatory = $true)][string]$Source,
	[string]$Target = '',
	[switch]$Force
)

$ErrorActionPreference = 'Stop'

# Default target: the checkout this script lives in.
if (-not $Target) { $Target = Join-Path (Split-Path -Parent $MyInvocation.MyCommand.Path) '..\..' }
$Source = (Resolve-Path $Source).Path.TrimEnd('\')
$Target = (Resolve-Path $Target).Path.TrimEnd('\')
if ($Source -ieq $Target) { throw 'Source and Target are the same checkout.' }

$sourceModules = Join-Path $Source 'node_modules'
$targetModules = Join-Path $Target 'node_modules'
if (-not (Test-Path $sourceModules)) { throw "No node_modules in $Source (run yarn bootstrap there first)." }

# Same dependencies? The lock file decides what is installed.
$sameLock = (Get-FileHash (Join-Path $Source 'yarn.lock')).Hash -eq (Get-FileHash (Join-Path $Target 'yarn.lock')).Hash
if (-not $sameLock) {
	$message = "yarn.lock differs between ${Source} and ${Target}: the linked packages may not be the ones this commit asks for."
	if ($Force) { Write-Warning $message } else { throw "$message Pass -Force to link anyway." }
}

function New-Link([string]$Path, [string]$To) {
	New-Item -ItemType Junction -Path $Path -Target $To | Out-Null
}

# A node_modules that is itself a link (the old one-junction setup) is replaced; a real folder made by
# an earlier run of this script is rebuilt. A real install is never touched.
if (Test-Path $targetModules) {
	$existing = Get-Item $targetModules -Force
	if ($existing.LinkType) {
		$existing.Delete()
	} elseif (Test-Path (Join-Path $targetModules '.gard-linked')) {
		# Only links and the marker live here: removing a junction never removes what it points at.
		Get-ChildItem $targetModules -Force | ForEach-Object {
			if ($_.LinkType) { $_.Delete() }
			elseif ($_.PSIsContainer) {
				Get-ChildItem $_.FullName -Force | ForEach-Object { if ($_.LinkType) { $_.Delete() } }
				Remove-Item $_.FullName -Force -Recurse
			} else { Remove-Item $_.FullName -Force }
		}
		Remove-Item $targetModules -Force
	} else {
		throw "$targetModules is a real install; nothing to link."
	}
}

New-Item -ItemType Directory -Path $targetModules | Out-Null
Set-Content -Path (Join-Path $targetModules '.gard-linked') -Value "linked from $Source" -Encoding utf8

$linked = 0
$workspaces = 0
foreach ($entry in Get-ChildItem $sourceModules -Force) {
	if (-not $entry.PSIsContainer) { continue }
	$to = Join-Path $targetModules $entry.Name
	$workspaceLinks = @(Get-ChildItem $entry.FullName -Force | Where-Object { $_.LinkType })
	if ($entry.Name.StartsWith('@') -and $workspaceLinks.Count -gt 0) {
		# A scope holding workspace packages (@gauzy): a real folder, each workspace linked to THIS checkout.
		New-Item -ItemType Directory -Path $to | Out-Null
		foreach ($child in Get-ChildItem $entry.FullName -Force) {
			$childTo = Join-Path $to $child.Name
			$linkTarget = if ($child.LinkType) { [string]@($child.Target)[0] } else { $null }
			if ($linkTarget -and $linkTarget.StartsWith($Source + '\', [StringComparison]::OrdinalIgnoreCase)) {
				$local = Join-Path $Target $linkTarget.Substring($Source.Length + 1)
				if (Test-Path $local) { New-Link $childTo $local; $workspaces++ }
				else { Write-Warning "Workspace $($entry.Name)/$($child.Name) does not exist in this checkout: skipped." }
			} elseif ($child.PSIsContainer) {
				New-Link $childTo $child.FullName; $linked++
			}
		}
	} else {
		New-Link $to $entry.FullName; $linked++
	}
}

# Packages yarn kept next to a workspace (nohoist, version conflicts).
$nested = 0
foreach ($group in 'apps', 'packages', 'packages\plugins') {
	$groupDir = Join-Path $Source $group
	if (-not (Test-Path $groupDir)) { continue }
	foreach ($workspace in Get-ChildItem $groupDir -Directory -Force) {
		$from = Join-Path $workspace.FullName 'node_modules'
		if (-not (Test-Path $from)) { continue }
		$localWorkspace = Join-Path (Join-Path $Target $group) $workspace.Name
		if (-not (Test-Path $localWorkspace)) { continue }
		$to = Join-Path $localWorkspace 'node_modules'
		if (Test-Path $to) {
			$existing = Get-Item $to -Force
			if ($existing.LinkType) { $existing.Delete() } else { continue }
		}
		New-Link $to $from; $nested++
	}
}

Write-Host "Linked $linked packages, $workspaces workspaces of this checkout, $nested workspace node_modules folders."
