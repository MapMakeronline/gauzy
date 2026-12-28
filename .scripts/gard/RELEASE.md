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

## Versions

- **0.2.7** (28.12.2026): lista zadań: sortowanie po „Stan” i „Sprint” działa (był błąd 400), domyślnie alfabetycznie.
  Podsumowania tygodnia i miesiąca oraz Sesje działają też, gdy strefa w profilu jest zapisana z przesunięciem
  („Europe/Warsaw (UTC +01:00)”). Po wyjściu z Sesji znowu otwierają się okna i listy („Layout not found”). Podsumowanie dnia:
  działają widoki projektów, zadań i aktywności. Po nieudanym zapytaniu timer dalej zapisuje swój stan na dysku.
- **0.2.6** (16.12.2026): Zespół: na liście tylko zespoły pracownika, a zapamiętany zespół, który nie jest już jego, znika z wyboru.
  Koniec z odmową dostępu (403 „updating the active task”) przy starcie z wybranym zespołem: serwer dostaje identyfikator
  członkostwa w zespole, nie pracownika (dotyczyło administratorów i kierowników zespołu). Lista zadań (pole „Zadanie” i tabela)
  z wybranym zespołem pokazuje zadania przypisane do pracownika ORAZ zadania zespołu, każde raz (było: tylko te, które są
  jednym i drugim, stąd „Brak zadań”). Po zmianie organizacji tabela zadań odświeża się sama.
- **0.2.5** (16.12.2026): pokazuje sprint zadania: pod wybranym zadaniem w lewym panelu, w kolumnie „Sprint” tabeli Zadania
  i w szczegółach zadania („Bez sprintu” dla zadania bez sprintu; w tabeli puste pole).
- **0.2.4** (16.12.2026): bez zmian w działaniu, wydanie do sprawdzenia automatycznej aktualizacji z 0.2.3.
- **0.2.3** (14.12.2026): another account signing in on the same computer no longer works as the previous one
  (the user, employee, organization, caches and timer state are cleared on sign-out; a stored user that is not
  the account of the token is corrected at start, or the session ends). "Apply" without a change in "Change
  task" does nothing; the task details close after a switch from the table; a check with no release published
  says "you have the newest version". A profile damaged by 0.2.2 repairs itself at the first start of 0.2.3.
- **0.2.2** (14.12.2026): merge with `feat/desktop-timer` ("Add task" with the sprint, click on a task of the
  table, the task always required). Do not use on a computer shared by two accounts.
