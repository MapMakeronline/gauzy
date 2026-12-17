/**
 * GARD — KTO WIDZI PULPIT KIEROWNIKA (krok po kroku)
 * =================================================
 * Zakładka „Pulpit” (/pages/pulpit) ma dwa widoki:
 *   - widok KIEROWNIKA: cały zespół, sprint, kto pracuje teraz, alerty, projekty z terminem, godziny tygodnia, koszt
 *     pracy, ostatnie zrzuty ekranu z Timera i aplikacje/adresy;
 *   - widok PRACOWNIKA: mój dzień, moje godziny, moje zadania i terminy (tylko własne godziny).
 *
 * Widok kierownika dostaje konto, którego ROLA w Gauzy jest na liście GARD_DESK_MANAGER_ROLES (właściciel
 * i menedżer: SUPER_ADMIN, ADMIN, MANAGER — rola jak w Gauzy: Użytkownicy → rola konta). Każdy inny zalogowany widzi
 * widok pracownika.
 *
 * Dodatkowo (zwykle pusta) lista e-maili GARD_DESK_EXTRA_MANAGER_EMAILS: konto z tej listy dostaje widok kierownika
 * nawet bez roli menedżera (wielkość liter nie ma znaczenia).
 *
 * Jak dodać albo zabrać widok kierownika:
 *   1. Najlepiej: zmień rolę konta w Gauzy (Użytkownicy → edycja → Rola). Bez przebudowy.
 *   2. Wyjątek dla jednej osoby: dopisz e-mail do GARD_DESK_EXTRA_MANAGER_EMAILS, przebuduj webapp, odśwież stronę.
 *
 * Uwaga: rola decyduje tylko o WYGLĄDZIE pulpitu. Co kto może odczytać (godziny innych osób, stawki, kwoty, zrzuty
 * ekranu), nadal pilnują uprawnienia Gauzy po stronie serwera.
 *
 * Podgląd: osoba z prawem do godzin zespołu może otworzyć drugi widok adresem
 * /pages/pulpit?widok=kierownik albo /pages/pulpit?widok=pracownik.
 *
 * Decyzja Mestwina z 17.12.2026 (prototyp): widok kierownika według roli Gauzy — właściciel i menedżer.
 * Na kopii 17.12: biuro@biurogard.com ma rolę SUPER_ADMIN (widok kierownika), d.karwat@ — EMPLOYEE (widok pracownika).
 */
export const GARD_DESK_MANAGER_ROLES: readonly string[] = ['SUPER_ADMIN', 'ADMIN', 'MANAGER'];

/** Wyjątki: e-maile z widokiem kierownika bez roli menedżera (na start pusta). */
export const GARD_DESK_EXTRA_MANAGER_EMAILS: readonly string[] = [];
