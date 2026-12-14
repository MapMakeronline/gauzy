# Desktop timer — zmiany w forku

Ten dokument opisuje, czym timer desktopowy w tym forku różni się od Ever Gauzy, dlaczego, jak go zbudować i jak
testować. Gałąź: `feat/desktop-timer` (od `develop`, PR do `develop`). Jak inne gałęzie forka trafia do wydania przez
scalenie do gałęzi wydania (`gard/release-*`), z której budujemy produkcję.

> Repozytorium jest publiczne: nie wpisuj tu adresów serwerów, danych logowania ani szczegółów infrastruktury.
> Trzymaj je w dokumentacji wewnętrznej.

## Timer GARD 0.2.2 — scalenie z gałęzią `gard/timer` (14.12.2026)

Od wersji 0.2.2 ta gałąź jest scalona z Timerem GARD (`gard/timer`, wersje 0.2.0–0.2.1). Tam, gdzie obie wersje
robiły to samo inaczej, obowiązuje poniższe — **ma pierwszeństwo przed resztą tego dokumentu**:

- **Przerwa automatyczna zostaje.** Po 15 minutach bez myszy i klawiatury licznik sam przełącza się na zadanie
  „Przerwa”, liczone od ostatniej aktywności; powrót ręczny (`desktop-lib/src/lib/idle-break-watcher.ts`). Czyta
  systemowy czas bezczynności, więc nie zależy od `DETECT_INACTIVITY` ani `MEASURE_INPUT_ACTIVITY`. Okna Gauzy
  „Czy nadal pracujesz?” nie ma (obie wersje je wyłączały).
- **Zmiana zadania w trakcie pracy** (okno „Zmień zadanie”, klik w tabeli, przerwa) idzie jedną drogą
  `silentRestart()`: wysyła odcinek aktywności kończonego wpisu (inaczej serwer ukrywa wpis), pilnuje pary
  projekt–zadanie, a nieudaną zmianę cofa albo uruchamia licznik ponownie (`onRestartFailed`).
- **Lista projektów**: zespół jej nie zawęża (stąd), wyszukiwanie i zakres okna zmiany trzyma `SelectorService`
  (`term`, `scope`) z `gard/timer`.
- **Tabela zadań**: klik = start / przełączenie (stąd), bez zadań zakończonych i anulowanych, strony liczone po
  odfiltrowaniu (`FilteredServerDataSource`, z `gard/timer`).
- **Okno „Dodaj zadanie”**: stąd (ze sprintem); projekt jest w nim wymagany, bo licznik pracuje tylko na parze
  projekt–zadanie. Otwiera je wyłącznie przycisk „+ Dodaj” w rozwiniętym widoku.
  Lista sprintów to sprinty **całej organizacji**, nie projektu zadania: sprinty tygodniowe GARD są
  założone w jednym projekcie, a zbierają zadania ze wszystkich. Podpowiadany jest sprint aktywny, a gdy żaden
  nie jest aktywny – ten, w którego dniach jest dzisiaj (`tasks/current-sprint.ts`). Na liście nie ma sprintów
  zakończonych ani takich, których ostatni dzień minął (`isSprintOver`): zostaje bieżący i przyszłe.
  Termin jest pisany po polsku (15.12.2026), nie „Dec 15, 2026”. Robi to usługa dat aplikacji
  (`tasks/day-month-year-date.service.ts`, podpięta w `apps/desktop-timer/src/main.ts`); samego `format` na
  polu dać nie można, bo Nebular z wbudowaną usługą dat rzuca wtedy błąd i pole zostaje puste.
- **Nowe zadanie widać od razu.** Po zapisie w „Dodaj zadanie” tabela czyta wiersze ponownie, a przy zatrzymanym
  liczniku nowe zadanie (z projektem) staje się zadaniem licznika. Chodzący licznik zostaje przy swoim zadaniu.
  Wcześniej tabela czytała wiersze tylko przy zmianie projektu, zespołu albo wyszukiwania, więc nowe zadanie
  pojawiało się dopiero po ponownym uruchomieniu programu (`task-table.component.ts`, `onTaskAdded`).
- **Poziom aktywności klawiatury i myszy jest mierzony** (`MEASURE_INPUT_ACTIVITY = true`), jak do 0.2.1.
- **Okno „Zmień zadanie” nie ma pola „Opis”**; notatka chodzącego licznika zostaje bez zmian.
- **Start programu a sprawdzanie aktualizacji.** Główne nasłuchy procesu głównego są rejestrowane po sprawdzeniu
  aktualizacji (zapytanie do GitHuba). Gdy okno zgłosiło gotowość wcześniej, ginęły dwie rzeczy: nasłuch
  `update_timer_auth_config` (ustawienia organizacji, w tym zgoda na zrzuty – nowy profil nie robił zrzutów) i
  komunikat `time_tracker_ready` (okno stało na „00h 00m” do kliknięcia „Odśwież”). Teraz nasłuch jest na liście
  nasłuchów licznika, a okno jest pytane o gotowość drugi raz (`desktop-ipc.ts`, `apps/desktop-timer/src/index.ts`,
  test `desktop-ipc.listeners.spec.ts`).
- **Pamięć podręczna**: zadania i projekty 30 s, użytkownik z ustawieniami organizacji 5 min.
- **Budowa**: tylko `.scripts\gard\build-timer-gard.ps1` (opis w `.scripts/gard/RELEASE.md`). **Nie** uruchamiaj
  `yarn build:desktop-timer:windows` — zmienia pamięć npm całego konta. `node_modules` można podpiąć skryptem
  `.scripts\gard\link-node-modules.ps1` (dowiązuje `@gauzy/*` do tego katalogu, więc drzewa się nie mieszają).
- **Aktualizacje**: tylko wydania `MapMakeronline/gauzy` z tagiem `timer-gard-v<wersja>`
  (`DESKTOP_TIMER_APP_RELEASE_TAG_PREFIX`). Wersja w jednym miejscu: `apps/desktop-timer/src/package.json`.
- **Instalator** jest per użytkownik (bez administratora), nazwa `timer-gard`, język polski, serwer ustawiony z góry.

Kod UI timera to głównie `packages/desktop-ui-lib`, a proces główny Electrona to `packages/desktop-lib`. Oba pakiety
są wspólne z `apps/desktop` (Gauzy Desktop), więc zmiany działają też tam.

## Spis

1. [Zmiany](#zmiany)
2. [Reguły „na sztywno” — jak je przywrócić](#reguły-na-sztywno--jak-je-przywrócić)
3. [Przyczyny naprawionych błędów](#przyczyny-naprawionych-błędów)
4. [Build lokalny (Windows)](#build-lokalny-windows)
5. [Aktualizacje i wydania](#aktualizacje-i-wydania)
6. [Testy](#testy)
7. [Znane problemy i otwarte sprawy](#znane-problemy-i-otwarte-sprawy)

## Zmiany

| Co                                    | Zachowanie                                                                                                                                                                                                                         | Gdzie                                                                                                                       |
| ------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------- |
| Okno „Dodaj zadanie”                  | Pola: tytuł, projekt, **sprint** projektu (aktywny wybierany sam), status, priorytet, termin wykonania, szacunek (godz./min), opis. Usunięte: klient, zespół, tagi, rozmiar. Puste oszacowanie = brak (było 1 s).                 | `desktop-ui-lib/src/lib/tasks/`, `TimeTrackerService.getProjectSprints()`                                                   |
| Tworzenie zadań przy działającym timerze | Pole „Projekt” w oknie dodawania nie jest blokowane przez działający timer (blokada dotyczy tylko wyboru projektu na ekranie timera).                                                                                             | `project-selector.component.ts` (`disabled$`)                                                                                |
| Lista projektów                       | Zespół nie zawęża już listy projektów (lista bywała pusta). Wpisana fraza obowiązuje też przy doczytywaniu kolejnych stron.                                                                                                       | `project-selector.service.ts`, `team-selector.component.ts`                                                                 |
| Tabela zadań                          | Pokazuje zadania projektu wybranego w timerze; zaznaczony wiersz idzie za zadaniem timera.                                                                                                                                         | `task-table/` (moduły selektorów bez `providers`)                                                                           |
| Kliknięcie zadania w tabeli           | Timer stoi: zadanie (i jego projekt) trafia do timera + pytanie „Rozpocząć pracę?”. Timer działa: pytanie „Przełączyć?” → restart na nowym zadaniu (bieżący wpis czasu się kończy, zaczyna się nowy), jak z okna zmiany. Odznaczenie wiersza w trakcie pracy nie czyści zadania. | `task-table.component.ts`, `+state/timer-start-request.service.ts`                                                          |
| Restart przy zmianie zadania          | Błąd restartu nie zawiesza już timera (stan „restartuje się” na zawsze, zablokowane przyciski); brak zsynchronizowanego interwału zaraz po starcie nie rzuca wyjątku.                                                              | `time-tracker.component.ts` (obsługa `IgnitionState.RESTARTING`, `silentRestart()`)                                          |
| Zadanie zawsze wymagane               | Bez zadania timer nie wystartuje, niezależnie od ustawienia organizacji; komunikat „Wybierz zadanie, aby rozpocząć pracę”.                                                                                                          | `time-tracker/timer-required-fields.ts` (`ALWAYS_REQUIRE_TASK`)                                                             |
| Bez wykrywania bezczynności           | Nie ma pytania „czy nadal pracujesz?” po minutach bez myszy/klawiatury.                                                                                                                                                            | `desktop-lib/src/lib/config/inactivity-policy.ts` (`DETECT_INACTIVITY`)                                                     |
| Bez poziomu aktywności                | **Od 0.2.2 wyłączone – aktywność jest mierzona.** Wcześniej: odcinki czasu wysyłały 0 % aktywności klawiatury, myszy i ogólnej (także z ActivityWatch). Stała została jako przełącznik.                                                                                 | `inactivity-policy.ts` (`MEASURE_INPUT_ACTIVITY`), `desktop-lib/src/lib/desktop-timer.ts`                                    |
| Świeższe dane                         | Pamięć podręczna: zadania 1 dzień → 30 s, projekty 1 h → 30 s, użytkownik z ustawieniami organizacji 24 h → 5 min.                                                                                                                 | `desktop-ui-lib/src/lib/services/*-cache.service.ts`                                                                         |
| Tłumaczenia                           | `TASKS_PAGE.DUE_DATE` (pl) „Termin płatności” → „Termin wykonania” (sekcja faktur bez zmian); nowe klucze `TIMER_TRACKER.TASK_REQUIRED`, `TIMER_TRACKER.TASK_FORM.*` i `TIMER_TRACKER.TASK_TABLE.*` (pl, en).                                                  | `packages/ui-core/i18n/assets/i18n/{pl,en}.json` (build timera kopiuje je do aplikacji)                                     |

## Reguły „na sztywno” — jak je przywrócić

Trzy zachowania nie zależą od ustawień organizacji. Każde to jedna stała z komentarzem i testem:

| Stała                    | Plik                                                     | Wartość | Żeby wrócić do ustawień organizacji                   |
| ------------------------ | -------------------------------------------------------- | ------- | ----------------------------------------------------- |
| `ALWAYS_REQUIRE_TASK`    | `packages/desktop-ui-lib/src/lib/time-tracker/timer-required-fields.ts` | `true`  | `false` → decyduje „Wymagaj zadania” organizacji       |
| `DETECT_INACTIVITY`      | `packages/desktop-lib/src/lib/config/inactivity-policy.ts` | `false` | `true` → decyduje „Śledź nieaktywność” organizacji     |
| `MEASURE_INPUT_ACTIVITY` | `packages/desktop-lib/src/lib/config/inactivity-policy.ts` | `true` (od 0.2.2, decyzja z 14.12) | `false` → odcinki wysyłają 0 % aktywności |

Po zmianie popraw testy obok (`timer-required-fields.spec.ts`, `inactivity-policy.spec.ts`) — pilnują tych wartości.

Dlaczego na sztywno: ustawienia organizacji docierały do timera z opóźnieniem do doby (patrz niżej), a tych zachowań
nie chcemy w ogóle. Po skróceniu pamięci użytkownika do 5 min ustawienia z weba działają już normalnie, więc
przestawienie stałych to realna opcja.

## Przyczyny naprawionych błędów

Warto znać przed dalszymi zmianami:

- **Osobne kopie stanu w leniwych modułach.** Moduły `ProjectSelectorModule`, `TeamSelectorModule`,
  `TaskSelectorModule`, `ClientSelectorModule`, `NoteModule`, `TimeTrackerFormModule` deklarowały w `providers`
  usługi, które są `providedIn: 'root'`. Leniwie ładowany `TaskTableModule` (zakładka „Zadania”) importował je i
  dostawał **własne** kopie sklepów — tabela nie widziała projektu ani zadania timera. **Nie dodawaj tych usług do
  `providers` modułów**: mają być jedną instancją na aplikację.
- **Zespół filtrował projekty, a projekt zespoły.** Wybrany (lub zapamiętany z poprzedniej sesji) zespół zawężał listę
  projektów, często do zera.
- **Restart bez obsługi błędów.** Strumień `ignition$` dla `RESTARTING` nie łapał wyjątków: pierwszy błąd kończył
  subskrypcję i timer zostawał w stanie przejściowym. `silentRestart()` czytał pola z `LAST_SYNCED_INTERVAL` bez
  sprawdzenia (pusto w pierwszych minutach pracy).
- **Długie pamięci podręczne.** `TaskCacheService` (1 dzień), `ProjectCacheService` (1 h) i `UserOrganizationCacheService`
  (24 h, **zapisywane na dysku**, więc restart aplikacji ich nie czyścił). Ta ostatnia niesie ustawienia organizacji
  (`/user/me`) — stąd „ustawienie w webie nie działa”.

## Build lokalny (Windows)

Pełny build instalatora: `yarn build:desktop-timer:windows` (Node 26, Yarn 1.22). Pierwszy raz ok. 20–60 min (z
pamięcią nx szybciej), dysk: kilkanaście GB na `node_modules` + `dist`.

1. **Własne `node_modules`.** Build przebudowuje moduły natywne pod Electrona (`electron-builder install-app-deps`) i
   nakłada łatki w `node_modules`. Nie buduj na `node_modules` współdzielonych (np. junction z innego klonu) — zepsujesz
   je pozostałym. `yarn install --frozen-lockfile` w katalogu, z którego budujesz.
2. **Visual Studio dla node-gyp.** Wymagane Build Tools 2019 lub nowsze z narzędziami C++ i Windows SDK. Jeśli build
   pada na `Could not find any Visual Studio installation to use` (wyszukiwanie przez PowerShell bywa zawodne), wskaż
   instalację zmiennymi, jak w wierszu poleceń VS (przykład dla Build Tools 2019 — dopasuj ścieżkę i wersje):

   ```bash
   export VCINSTALLDIR='C:\Program Files (x86)\Microsoft Visual Studio\2019\BuildTools\VC\'
   export VSCMD_VER='16.11.34301.259'          # vswhere -property installationVersion
   export WindowsSDKVersion='10.0.19041.0\'
   export GYP_MSVS_VERSION=2019 npm_config_msvs_version=2019
   ```

3. **Plik `.env`** w katalogu głównym (ignorowany przez git). Dla buildu testowego, który instaluje się obok
   oficjalnego timera i nie pobiera jego aktualizacji:

   ```dotenv
   DESKTOP_TIMER_APP_NAME=timer-test
   DESKTOP_TIMER_APP_DESCRIPTION=Timer TEST
   DESKTOP_TIMER_APP_ID=online.mapmaker.timer.test
   DESKTOP_TIMER_APP_PROTOCOL=timer-test
   ```

   Repo aktualizacji nie trzeba ustawiać: domyślnie jest forkiem (patrz „Aktualizacje i wydania”).

   Pusty `I18N_FILES_URL` = tłumaczenia z `packages/ui-core/i18n` (te z forka). Pozostałe zmienne: `.scripts/env.ts`.

4. **Wynik:** `dist/apps/desktop-timer-packages/<nazwa>-x64-<wersja>.exe` (instalator NSIS, per-machine — wymaga
   administratora; niepodpisany — SmartScreen „Nieznany wydawca”) oraz `win-unpacked/` (do uruchomienia bez instalacji).

5. **Nie commituj** `apps/desktop-timer/src/package.json` po buildzie: krok `pack` wpisuje do niego nazwę, appId i
   konfigurację wydań z `.env`.

Przy pierwszym uruchomieniu wybierz „Własny serwer” i podaj adres API (z dokumentacji wewnętrznej). Dane i logi
aplikacji: `%APPDATA%\<DESKTOP_TIMER_APP_NAME>\` (log: `logs\main.log`).

## Aktualizacje i wydania

Timer sam sprawdza aktualizacje w **GitHub Releases** repozytorium `DESKTOP_TIMER_APP_REPO_OWNER/DESKTOP_TIMER_APP_REPO_NAME`.
W Ever Gauzy domyślnie to `ever-co/gauzy-desktop-timer` — pierwsza aktualizacja zastąpiłaby naszą wersję oficjalną.
**W forku domyślnie `MapMakeronline/gauzy`** (`.scripts/env.ts`), i to samo repo trafia do konfiguracji publikowania
(`build.publish` w `apps/desktop-timer/src/package.json`, a przy buildzie z `.env` — `DesktopTimerPackager`), więc
updater i `--publish` zawsze wskazują jedno repo. Fork nie ma wydań: timer nie znajdzie aktualizacji (w logu
`No stable release found` / `404 latest-x64.yml` — to oczekiwane). **Gdy powstanie repo wydań, podmień domyślną
nazwę w `.scripts/env.ts` i w `apps/desktop-timer/src/package.json`.** Kod updatera:
`packages/desktop-lib/src/lib/desktop-updater.ts`, `strategies/concretes/cdn-update.ts`.

- Repo wydań musi być publiczne (zapytanie do API GitHuba jest bez logowania).
- Updater bierze najnowsze wydanie, które ma plik kanału `latest-x64.yml` (Windows x64). Nie mieszaj w jednym repo
  wydań timera i Gauzy Desktop — oba publikują ten sam plik kanału.
- Skrypty `build:desktop-timer:windows:release:gh:x64` ustawiają kanał `latest-x64` i publikują (`--publish=always`);
  lokalny build bez `release` tworzy `latest.yml`, którego updater nie czyta.
- Wydanie musi mieć wyższą wersję niż zainstalowana. Wersja pochodzi z `version` w `apps/desktop-timer/package.json`
  i `apps/desktop-timer/src/package.json` (obecnie `0.1.0`); przy wydaniach podbija ją `.scripts/bump-version-electron.js`
  na podstawie tagów repozytorium.
- Repo wydań: do ustalenia w zespole.

## Testy

```bash
# Node 26 w PATH
node node_modules/jest/bin/jest.js -c packages/desktop-ui-lib/jest.config.ts --runInBand
node --experimental-vm-modules node_modules/jest/bin/jest.js -c packages/desktop-lib/jest.config.ts --runInBand
```

Testy `desktop-ui-lib` potrzebują wygenerowanego `packages/ui-config/src/lib/environments/environment.ts`
(`yarn config:dev`). Kontrola typów z szablonami Angulara:
`node node_modules/@angular/compiler-cli/bundles/src/bin/ngc.js -p packages/desktop-ui-lib/tsconfig.lib.json --noEmit`
(błędy typów Google Maps w `ui-core/shared` są stare i niezwiązane).

Nowe testy: `project-selector.service.spec.ts` (zespół nie filtruje, fraza na kolejnych stronach),
`timer-required-fields.spec.ts` (`isTaskRequired`), `desktop-lib/.../config/inactivity-policy.spec.ts`.

Lista do sprawdzenia w działającej aplikacji:

- [ ] „Dodaj zadanie”: okrojone pola, sprint projektu, „Termin wykonania”; działa przy włączonym timerze.
- [ ] Lista projektów: wszystkie widoczne; wyszukiwanie, także przy przewijaniu.
- [ ] Zmiana projektu → tabela pokazuje zadania tego projektu.
- [ ] Klik w zadanie: stop → „Rozpocząć?”; praca → „Przełączyć?” → nowy wpis czasu, aplikacja się nie zawiesza.
- [ ] Start bez zadania → „Wybierz zadanie, aby rozpocząć pracę”.
- [ ] Brak pytania o bezczynność; odcinki z mierzonym poziomem aktywności (od 0.2.2).
- [ ] Zadanie zapisane w „Dodaj zadanie” jest od razu w tabeli i w polu „Zadanie”.
- [ ] Zadanie dodane w przeglądarce widoczne w timerze najpóźniej po 30 s.

## Znane problemy i otwarte sprawy

- **Nieprzetestowane w działającej aplikacji** w chwili pisania (stan: kompilacja + testy jednostkowe, build
  instalatora przechodzi). Lista wyżej.
- **Logowanie przez SSO.** Timer loguje tylko e-mailem i hasłem, kodem z maila albo przez przyciski Google/GitHub itd.
  (`*_AUTH_LINK` w env). Nie ma logowania przez OIDC (np. Zitadel/Authentik). Konto bez hasła w Gauzy dostaje
  `401` na `/api/auth/signin.email.password`.
- **Ukrywanie zakończonych zadań w tabeli** — robione osobno (inna gałąź); przy łączeniu uwaga na konflikty w
  `task-table/`.
- **Sprint w formularzu** pokazuje sprinty projektu z `/organization-sprint` (bez zakończonych). Gdy projekty nie mają
  sprintów, pole zostaje na „Bez sprintu (backlog)”. Lista wymaga uprawnienia `ORG_SPRINT_VIEW`: na samym `develop`
  pracownik go domyślnie nie ma (dodaje je gałąź `gard/hubstaff-parity`) — wtedy pole jest puste, a zadanie trafia do
  backlogu. Etykiety pola to własne klucze timera `TIMER_TRACKER.TASK_FORM.*` (nie `TASKS_PAGE.SPRINT`, żeby nie
  kolidować z tą gałęzią przy scalaniu).
- Komunikat `TASK_SELECTED` z tabeli ma obsługę tylko w aplikacji `agent`; w timerze jest ignorowany (błąd łapany).
