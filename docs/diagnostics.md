# Diagnostyka Hulldown

[Instrukcja dla testerów Windows i próba powrotu do garażu](windows-recovery.md) obejmuje również przypadek, w którym nie można otworzyć aplikacji.

## Jak odczytać TXT

1. Sprawdź identyfikator kompilacji, wersję aplikacji, platformę, stan zapisu i przedział czasu. Dwie paczki o tej samej wersji mogą mieć różne identyfikatory. Po aktualizacji sprawdź też wpis `launch` dla badanego uruchomienia. Czas zdarzeń jest w UTC. Pola `day` i `time` przy bitwach odpowiadają czasowi lokalnemu.
2. Znajdź `>>> PROBLEM`. Pole `lastOp` wskazuje ostatnią operację z pominięciem wykrywania kont po otwarciu menu. `R` oznacza uruchomienie, `O` operację, a `O0` zdarzenie bez przypisanego wywołania. Szukaj powiązanych wpisów z tym samym numerem. `sourceOp` łączy żądania korzystające ze wspólnego skanu. Etykiety B01, B02 obowiązują w danym uruchomieniu, także przy zastąpieniu tymczasowego wyniku pełnym raportem.
3. Porównaj stan zapisu z tym, co widział gracz. `saved-setup` oznacza wykrycie startu. `saved-wg` i `saved-dossier` oznaczają szacunki z liczników. `saved-garage`, `saved-replay` lub `saved-temp` potwierdzają pełny wynik. `scan-complete` podaje liczbę oczekujących w historii konta. `scan-applied` dotyczy odebrania danych przez interfejs. Szukaj potem `session-view` lub `monitor-view` z tą samą wersją danych. Brak potwierdzenia może oznaczać również, że użytkownik oglądał inny ekran.
4. `empty` oznacza sprawdzone źródło bez wyniku, `skip` pominięcie, `cancel` wycofanie lub nieaktualny wynik, a `retry` ponowienie. Sukces IPC mówi o wykonaniu wywołania. Przy pustej odpowiedzi sprawdź decyzję usługi. Np. HTTP 200 oraz `wg-tanks-api error` oznaczają odrzucenie zapytania przez WG. Stan `confirmed` potwierdza przynajmniej jedną poprawną odpowiedź WG w tym uruchomieniu.
5. Przy `unconfirmed-*` poprzedni proces nie potwierdził zamknięcia. Sprawdź ostatni etap i operacje bez zakończenia. To nie rozstrzyga, czy aplikacja uległa awarii, czy komputer został wyłączony.

### Gdy gracz widzi pomoc zamiast analizy

Przy znaczniku sprawdź `modal=coach-help` (pomoc), `stats` (szczegóły lub statystyki), `coach` (analiza) lub `training` (trening). Otwarcie pomocy może dać `dialog ok` również przy braku wyniku. Dopiero `report-view ok` z `modal=coach` i `match=true` potwierdza odebranie analizy właściwego wpisu. Brak trasy sprawdź osobno w `map-view`.

| Ślad w TXT | Jak go odczytać |
|---|---|
| `garage-missing`, `garage-empty` | Brak katalogu lub sprawdzony katalog bez plików wyników |
| `garage-denied`, `garage-busy`, `garage-incomplete`, `garage-format` | Odmowa dostępu, blokada, urwany zapis lub nieobsługiwany format |
| `garage-owner`, `garage-unmatched` | Obcy gracz lub brak dopasowania. Sprawdź też `replay`, `reports` oraz `empty` lub `skip` |
| `garage-ambiguous`, `garage-mismatch` | Kilka możliwych dopasowań albo odrzucony wynik, np. z powodu innego pojazdu lub areny |
| `scan-unchanged`, `scan-applied` | Interfejs pozostawił poprzedni widok albo odebrał zmianę. Powiąż numer wersji z `session-view` |

TXT pozwala ustalić, kiedy skaner odczytał wynik. Nie zawiera informacji, które okno gracz otworzył w WoT ani kiedy klient zapisał plik. Do porównania użyj godzin z [tabeli prób](windows-recovery.md). Starsze braki mogą wymagać włączenia szczegółów i ponownego skanu.

## Zakres i prywatność

- Domyślnie działa lokalny dziennik ostatnich 1800 wpisów z maksymalnie 7 dni. Usuwanie starszych wpisów następuje podczas działania aplikacji. Błędy, limity czasu i znaczniki chronią część historii wokół incydentu w ramach tego samego limitu. Długie serie zdarzeń nadal mogą wyprzeć wcześniejsze wpisy. Liczniki luk są w nagłówku.
- Główna historia w `diagnostics.jsonl` jest zapisywana asynchronicznie. Mały `diagnostics-state.json` zawiera etap startu i ustawienia niezależne od SQLite. Nagłe zakończenie może utracić ostatnią porcję wpisów. Jeżeli katalog jest niedostępny, wyeksportuj bufor przed zamknięciem okna. Aplikacja nie wykona eksportu w trakcie całkowitego zawieszenia głównego procesu.
- Zmiana gracza lub regionu, wyczyszczenie historii i wyłączenie rejestrowania kasują bufor i lokalną historię. Zapisane przez użytkownika TXT pozostają w wybranym miejscu. Raport zawiera godziny, liczebności prób, kontekst ekranu i kody decyzji. Przejrzyj go przed ręcznym udostępnieniem.
- Szczegółowe logi włącz na 15 minut, gdy potrzeba czasów odczytu pamięci podręcznej, udanych dopasowań, kolejnych etapów migracji lub decyzji dotyczących starszych braków. Przy problemach ze startem zaznacz opcję objęcia następnego uruchomienia. W razie braku wcześniejszych liczników rozpocznij nową próbę przed bitwą.
- Politykę IPC utrzymuj w [diagnostic-policy.ts](../src/main/services/diagnostic-policy.ts), a dozwolone ekrany i zdarzenia w [shared/diagnostics.ts](../src/shared/diagnostics.ts). Nowe kanały rejestruj przez wspólną funkcję `handle`. Przekazuj wyłącznie określone z góry kody, liczniki i flagi. Nie przekazuj argumentów wywołań, obiektów wynikowych, tekstów błędów ani danych formularzy.

## Weryfikacja przed przekazaniem testerom

| Scenariusz | Oczekiwany ślad lub wynik | Test | Wynik na Linuksie |
|---|---|---|---|
| IPC i trasy | 49 kanałów, w tym 2 wyłączone z automatycznego logowania, 12 definicji tras | diagnostics, diagnostic-bridge | Zgodne z kodem, rejestracją i preloadem |
| Import przy wcześniejszym wyjściu | Jedna bitwa, zmiana źródła i odbiór wyniku przez Sesję | recovery-flow, replay-upgrade, Electron offline-qa | Trzy automatyczne skany co 30 s. Oczekiwanie → 1337 z liczników → 1200 z garażu. Zaktualizował się otwarty raport |
| Przerwane uruchomienie i dwie instancje | `second-instance`, `unconfirmed-vue` | Uruchomienie drugiej kopii i przerwanie własnego procesu testowego | Potwierdzone po restarcie |
| Brak SQLite i błąd migracji | `sqlite-binding` lub `sqlite-migration` | Osobne kopie paczki z brakującym modułem i syntetycznym konfliktem schematu | Różne przyczyny w TXT |
| Puste okno i preload | `vue-not-ready` po 12 s, dodatkowo `preload` przy błędzie mostu | Zmienione kopie testowe ASAR | Rozróżnione w lokalnym dzienniku |
| Brak WASM, teren, awaria, limit, zmiana bitwy | `wasm-read`, `map-missing`, `worker-crash`, `worker-limit` lub `worker-replaced` | Kopia paczki bez WASM, diagnostic-map, battle-map | Potwierdzone. Limit i awarie procesu analizy symulowane |
| WG i aktualizacje | Rozdzielone HTTP, błędy API, nieprawidłowa odpowiedź, brak aktualizacji i limit | diagnostics, public-sync, updater | Przeszły symulacje. Zwykła paczka uzyskała też potwierdzoną odpowiedź WG |
| Równoległy skan, zmiana profilu, północ | Numer wspólnej operacji, kolejka, odrzucenie starej odpowiedzi, nowe dane | diagnostics, scan-store, public-sync i przeładowanie okna | Potwierdzone |
| Uśpienie, wznowienie, brak odpowiedzi, powrót sieci | `suspend`, `resume`, `window-response`, `offline`, `online` | diagnostic-startup, smoke-diagnostics | Symulowane zdarzenia Electron i przeglądarki |
| Błędne IPC, błąd interfejsu i znacznik | `failure-validation`, `window-error`, `>>> PROBLEM` z kontekstem | smoke-diagnostics, menu i Ctrl+Shift+M w Electronie | Potwierdzone w podglądzie TXT i po restarcie |
| Zapis, anulowanie, brak miejsca i uprawnień | Brak ścieżek i sekretów, eksport z RAM, zachowanie starego pliku | diagnostics, diagnostic-bridge | Zapis rzeczywistych plików. Wynik okna systemowego i błędy dysku symulowane |
| Rotacja, przepełnienie, uszkodzony wpis, wyłączenie | Liczniki luk, zachowany incydent, usunięcie danych po wyłączeniu | diagnostics i dwukrotny start paczki | Potwierdzone, także jednorazowe logi po restarcie |
| Instalacja, start, reinstalacja | Przywrócona historia, działające IPC, baza i UI | test:linux-install | Przeszedł test ZIP i ponownej instalacji w osobnym XDG |
| Windows x64 | Archiwum ASAR z WG w procesie głównym i właściwy moduł SQLite | Forge package, check-windows-build i porównanie pliku binarnego | Sprawdzono kompilację na Linuksie. Instalator Squirrel, natywny Windows i klient gry wymagają osobnego testu |

Dalsze przypadki plików i liczników opisuje [tabela odzyskiwania](windows-recovery.md#zakres-weryfikacji-technicznej).
