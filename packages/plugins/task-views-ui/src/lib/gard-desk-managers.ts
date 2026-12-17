/**
 * GARD — KTO WIDZI PULPIT KIEROWNIKA (krok po kroku)
 * =================================================
 * Zakładka „Pulpit” (/pages/pulpit) ma dwa widoki:
 *   - widok KIEROWNIKA: cały zespół, sprint, kto pracuje teraz, alerty, projekty z terminem, godziny tygodnia, koszt pracy;
 *   - widok PRACOWNIKA: mój dzień, moje godziny, moje zadania i terminy (tylko własne godziny).
 *
 * Widok kierownika dostają konta, których e-mail jest na liście poniżej (wielkość liter nie ma znaczenia).
 * Każdy inny zalogowany widzi widok pracownika.
 *
 * Jak dodać albo zabrać widok kierownika:
 *   1. Dopisz (albo usuń) e-mail w liście poniżej, w cudzysłowie, z przecinkiem na końcu linii.
 *   2. Przebuduj webapp i odśwież stronę.
 *
 * Uwaga: lista decyduje tylko o WYGLĄDZIE pulpitu. Co kto może odczytać (godziny innych osób, stawki, kwoty), nadal
 * pilnują uprawnienia Gauzy po stronie serwera: konto z tej listy bez prawa do godzin zespołu zobaczy w widoku
 * kierownika tylko swoje godziny.
 *
 * Podgląd: osoba z prawem do godzin zespołu (np. właściciel, menedżer) może otworzyć drugi widok adresem
 * /pages/pulpit?widok=kierownik albo /pages/pulpit?widok=pracownik.
 *
 * Decyzja Mestwina z 17.12.2026: widok kierownika dostaje konto biuro@biurogard.com, reszta widok pracownika.
 */
export const GARD_DESK_MANAGER_EMAILS: readonly string[] = [
	'biuro@biurogard.com' // GARD – konto biura (Pani Ania)
];
