# Test Hulldown na Windowsie

## Jeśli coś nie działa

1. W menu Hulldown wybierz **Oznacz problem** na ekranie, na którym wystąpił błąd. W otwartym raporcie możesz użyć **Ctrl+Shift+M**. Zanotuj godzinę i opisz w dwóch zdaniach, co miało się wydarzyć i co było widać.
2. Wejdź w **Ustawienia → Diagnostyka**, wybierz **Zapisz raport diagnostyczny** i wskaż plik TXT. Możesz to zrobić od razu, nawet kiedy widzisz trwające zadanie. Po zawieszeniu otwórz Hulldown ponownie i spróbuj wyeksportować raport.
3. Przejrzyj TXT przed ręcznym przekazaniem go osobie prowadzącej test. Dołącz krótki opis. Przy błędzie wizualnym możesz dołączyć sprawdzony zrzut samego problemu. Zachowaj u siebie profil, pliki gry, powtórki i logi systemowe.
4. Jeśli zabrakło szczegółów, zachowaj pierwszy TXT. Włącz szczegółowe logi na 15 minut dla odpowiedniego obszaru lub całości. Przy problemie ze startem wybierz też następne uruchomienie. Powtórz czynność, oznacz problem i zapisz nowy TXT.

## Próba wcześniejszego powrotu do garażu

**Co odblokowuje Trenera?** Hulldown musi podczas skanu odczytać pełny wynik tej konkretnej bitwy losowej rozegranej jednym pojazdem. Nie musisz zostać do końca, jeśli gra udostępni taki wynik później. Najpierw poczekaj na koniec meczu. W zwykłej grze warto wtedy spróbować otworzyć wynik tej bitwy z powiadomienia w garażu WoT. Same sumy sesji nie wystarczą. Nie wiadomo jeszcze, które okno w danej wersji WoT zapisuje plik.

### Krótki test dla gracza na Windowsie

1. Uruchom Hulldown przed grą. Sprawdź konto, region i folder z datowanymi plikami `.wotreplay` również przy instalacji na innym dysku. Włącz zapis **wszystkich** powtórek w WoT. Zapisz wersje WoT i Hulldown, WGC lub Steam oraz strefę czasową. W Hulldown wybierz **Sesja → Wszystkie**. Włącz automatyczne skany na próby K–D.
2. Rozegraj kontrolę K do końca. Każdy kolejny wiersz to **osobna bitwa losowa jednym czołgiem**. Po zniszczeniu wróć wcześniej do garażu. Zanotuj godzinę startu i końca meczu. Po końcu obserwuj przez podobny czas przed czynnością i po niej, najlepiej po dwa skany co 30 s. Nie otwieraj dodatkowych okien. Zapisz powrót do Hulldown, bo po dłuższej przerwie może wywołać skan.
3. Zapisuj stan tego samego wiersza i godzinę zmiany. Użyj oznaczeń **brak wpisu / oczekiwanie / licznik / pełny z powtórki / pełny z garażu**. Jeśli pełny wynik był już wcześniej, powtórz próbę na nowej bitwie. Nie przypisuj zmiany kliknięciu bez porównania z A.

| Próba | Jedyna czynność po końcu meczu | Start / koniec | Przed → po, godziny | Analiza zgodna? |
|---|---|---|---|---|
| K | Pozostań w bitwie do końca. Sprawdź wynik po skanie. | | | |
| A | Zostań w garażu bez otwierania statystyk przez co najmniej dwa skany. | | | |
| B | Otwórz wyłącznie statystyki całej sesji w WoT. | | | |
| C1 | Z powiadomienia lub historii WoT otwórz wynik tej bitwy. Zostań na pierwszej zakładce. | | | |
| C2 | W innej bitwie otwórz wynik i przejdź do szczegółów w WoT. Zapisz czasy obu kliknięć. | | | |
| D | Otwórz tylko Sesję i Statystyki lub Szczegóły w Hulldown. | | | |
| E | Przed bitwą wyłącz automatyczny skan. Po końcu ponów skan, otwórz wynik tej bitwy w WoT, sprawdź stan i ponów skan. Przywróć ustawienie. | | | |

4. Kliknij **Trener**. Pomoc z informacją o brakującym raporcie oznacza, że analizy jeszcze nie ma. Porównaj w analizie i statystykach mapę, czołg, godzinę, obrażenia i rezultat z grą. Sprawdź, czy wpis jest tylko jeden. Trasa i strzały wymagają osobno obsługiwanej powtórki. Liczniki i szacunki nie zaliczają treningu.
5. Nadal brakuje wyniku? Sprawdź konto, region, folder i włączony zapis wszystkich powtórek. Zachowaj plik tej bitwy. Ponów skan, gdy gra skończy zapis. Brak pliku, nieobsługiwany format lub niejednoznaczne dopasowanie mogą uniemożliwić odzyskanie wyniku.
6. Przy pierwszej rozbieżności naciśnij **Ctrl+Shift+M** w tym oknie. W **Ustawienia → Diagnostyka** przejrzyj raport i zapisz **jeden sprawdzony TXT**. W razie potrzeby przed powtórką próby włącz szczegóły na 15 minut. Dołącz tylko tabelę, wersje, WGC/Steam i godziny ze strefą. Oznacz bitwy literami. Zachowaj nick, ścieżki, pliki gry i profil u siebie.

## Gdy okno się nie otwiera

- Zanotuj, na którym kroku zatrzymała się próba. Rozróżnij instalację, uruchomienie ze skrótu i puste okno. Podaj wersję paczki, godzinę, kod błędu i krótki sprawdzony fragment komunikatu bez nazw użytkowników i ścieżek.
- W Eksploratorze wklej `%APPDATA%\hulldown`. Sprawdź, czy `diagnostics.jsonl` i `diagnostics-state.json` mają aktualną godzinę zapisu. Na Linuksie jest to zwykle `~/.config/hulldown`. Otwórz je lokalnie w edytorze tekstu. Jeśli eksport jest niedostępny, wystarczą ostatni etap `stage` i sprawdzone końcowe kody zdarzeń.
- Błąd instalatora lub środowiska przed początkiem kodu aplikacji może nie pozostawić żadnego wpisu. Brak pliku może też wynikać z wyłączenia diagnostyki albo braku uprawnień. Nie przesyłaj całego katalogu, zrzutu pamięci ani dzienników systemu.

Więcej informacji zawiera [opis diagnostyki](diagnostics.md).

## Zakres weryfikacji technicznej

`offline-qa` w kompilacjach gałęzi QA wyłącza pobrania WG. Pozwala sprawdzić import, garaż i lokalne liczniki. Sam stan `configured` potwierdza jedynie konfigurację. Do próby z aktualnymi licznikami WG potrzebna jest odpowiedź usługi. Nie zapisuj ani nie przekazuj klucza.

Na Windowsie lub Linuksie po instalacji zależności w repozytorium wykonaj w obsługiwanej wersji Node następujące polecenie.

```sh
npm test -- recovery-flow.test.ts wot-cache.test.ts replay-upgrade.test.ts replay-retry.test.ts local-results.test.ts abandoned-backfill.test.ts scan-store.test.ts
```

| Scenariusz | Oczekiwany ślad lub wynik | Test | Wynik lokalny na Linuksie |
|---|---|---|---|
| WGC i Steam, inny dysk i znaki narodowe | Profil roamingowy niezależny od folderu gry | wot-cache | Przeszła symulacja ścieżek Windows i odczyt dodatkowej biblioteki Steam na Linuksie |
| Brak folderu, pusty, odmowa dostępu, nieznany format | Różne kody `garage-missing`, `garage-empty`, `garage-denied`, `garage-format` | recovery-flow | Przeszedł, odmowa symulowana |
| Zablokowany plik i niedopisany blok | `replay-busy` lub `replay-incomplete`, ponowny odczyt, `saved-replay` | recovery-flow | Przeszedł, blokada symulowana |
| Nadpisany plik tymczasowy, ten sam i inny czołg | `temp-unmatched`, brak błędnego przypisania | recovery-flow | Przeszedł |
| Powrót do garażu, brak WG, spóźniony raport | `saved-setup`, `saved-dossier`, `saved-garage` z tą samą etykietą bitwy | recovery-flow | Przeszedł na syntetycznych plikach i SQLite po ponownym otwarciu bazy |
| Dwa możliwe starty lub sprzeczny pojazd, mapa lub arena | `garage-ambiguous` lub `garage-mismatch`, brak błędnej analizy | recovery-flow | Przeszedł, również po utracie jednego z plików i przy symulowanej blokadzie |
| Niedostępne i opóźnione WG | `wg-retry`, `counters-unchanged`, `saved-wg` | recovery-flow, replay-retry | Przeszedł z symulowaną usługą |
| Brak regionu w dawnym odczycie WG | Brak nowego oszacowania z tej pary | recovery-flow | Przeszedł |
| Poprzedni mecz trwał przy odczycie bazowym WG | Brak przypisania jego wyniku następnej powtórce | abandoned-backfill | Przeszedł |
| Dwa starty przed zapisem liczników | Suma tylko dla obu startów łącznie | local-results | Przeszedł |
| Właściwy plik tymczasowy, inne regiony i tryby | Zachowana tożsamość wiersza i właściwe źródło | replay-upgrade | Przeszedł |

Te wyniki obejmują syntetyczny układ garażu EU 2.4.2.2 i liczników 24/117 opisany w [granicach odczytu danych](replay-evidence.md). Potwierdzenie bieżącej wersji klienta wymaga próby w grze. Nieznany układ, brak dopasowania gracza do serwera lub brak wcześniejszego odczytu warto powtórzyć z logowaniem szczegółowym od początku gry. Automatyczny test instalatora Windows wymaga izolowanego runnera GitHub-hosted Windows. Testy lokalne go nie uruchamiają.
