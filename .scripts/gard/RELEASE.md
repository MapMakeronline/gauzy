# Timer GARD: build and release

Timer GARD is the desktop timer of this repository built with the GARD defaults of `.scripts/env.ts`
(name, application id, Polish, our server, updates from `MapMakeronline/gauzy`). Windows x64 only.

## Build

1. Check out the commit to release on the branch `gard/timer`. The working tree must be clean.
2. Dependencies: `yarn bootstrap`, or link them from a checkout that already has them:
   `powershell -ExecutionPolicy Bypass -File .scripts\gard\link-node-modules.ps1 -Source <that checkout>`
3. Raise `"version"` in `apps/desktop-timer/src/package.json` (the only place) and commit it. Installed
   timers update only to a higher version.
4. `powershell -ExecutionPolicy Bypass -File .scripts\gard\build-timer-gard.ps1 -NodeDir <folder with node 26>`

The script prints the three release files and writes `timer-gard-build-info.json` (version, tag, commit,
SHA-256 of the installer) next to them in `dist\apps\desktop-timer-packages\`.

## Release

Installed timers look at the releases of `MapMakeronline/gauzy`, take only tags that start with
`timer-gard-v`, and among them the newest release that carries `latest-x64.yml`.

1. Push the commit that was built.
2. Create the release with the tag `timer-gard-v<version>` on that commit, not marked as a pre-release
   (a draft is not seen by the timers; publish it when it is ready):

   ```
   gh release create timer-gard-v<version> --repo MapMakeronline/gauzy --target <commit> --title "Timer GARD <version>" --notes "<what changed>" dist/apps/desktop-timer-packages/timer-gard-x64-<version>.exe dist/apps/desktop-timer-packages/timer-gard-x64-<version>.exe.blockmap dist/apps/desktop-timer-packages/latest-x64.yml
   ```

3. Check on one computer: Settings, Update, "Check for update" (or wait up to an hour). The timer offers
   the new version, downloads it, and "Install" restarts it into the new version.

All three files are needed, with exactly these names. Never attach a `latest-x64.yml` of another
application to a `timer-gard-v*` release.

## What to know

- The installer is per user (`%LOCALAPPDATA%\Programs`): installing and updating need no administrator.
  A timer installed for the whole computer by an older installer (0.1.0) is not replaced by it: remove
  that one once, as an administrator, after its time has been uploaded (the old uninstaller deletes
  `%APPDATA%\timer-gard`).
- The installer is not signed. Windows SmartScreen warns about it, and Smart App Control refuses to run
  it. A code signing certificate removes both; until then the first install needs "Run anyway".
- Uninstalling keeps `%APPDATA%\timer-gard` (settings, sign-in and the time that was not uploaded yet).
- The repository and its releases are public: anyone can download the installer, and anyone who can
  publish a release there can ship a program to every timer. Keep two-factor sign-in on the accounts
  that can.
