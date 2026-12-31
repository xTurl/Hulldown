# Bezpieczne logowanie do Wargaming w Hulldownie

**Logowanie jest opcjonalne.** Bez połączenia konta możesz analizować powtórki, sprawdzać publiczne statystyki i wpisywać saldo ręcznie. Portfel, lista pojazdów w garażu i rezerwy osobiste wymagają zgody na dostęp do prywatnych danych WG.

## Przed zalogowaniem

1. Wybierz **Ustawienia**, następnie **Preferencje**. Sprawdź nick i region w sekcji **Konto Wargaming**.
2. Na współdzielonym komputerze pozostaw opcję zapamiętania wyłączoną. Gdy nie ufasz urządzeniu lub zainstalowanym rozszerzeniom przeglądarki, korzystaj z trybu ręcznego.
3. Kliknij **Połącz konto Wargaming**. Przeczytaj wyjaśnienie uprawnień. Dopiero po wybraniu **Przejdź do Wargaming** Hulldown otworzy domyślną przeglądarkę. Dla EU strona początkowa to `https://eu.wargaming.net/id/openid/`, dla NA i ASIA odpowiednio `na.wargaming.net` i `asia.wargaming.net`.
4. Sprawdź adres i zakres zgody na stronie Wargaming. Hasło oraz kod drugiego składnika podajesz wyłącznie na właściwej stronie logowania. W Hulldownie nie ma formularza na hasło ani kod. Anuluj, jeśli strona budzi wątpliwości.
5. Po zatwierdzeniu przeglądarka wraca na krótko do adresu `127.0.0.1` na Twoim komputerze. Strona powrotna niczego nie wymaga. Zamknij kartę i sprawdź status połączenia w Hulldownie. Jeśli upłynęły trzy minuty lub logowanie zostało anulowane, zamknij starą kartę przed kolejną próbą.

**Nie kopiuj ani nie wysyłaj adresu powrotnego.** Może zawierać token, który umożliwia dostęp do prywatnych danych. Aplikacja od razu przekierowuje przeglądarkę na prostą stronę bez parametrów. Nie może zagwarantować, że historia przeglądarki, rozszerzenie lub oprogramowanie rejestrujące ekran nie zachowa wcześniejszego adresu.

## Dlaczego WG pokazuje tak długą listę uprawnień?

Wargaming udziela szerszego dostępu, niż Hulldown wykorzystuje. Nie możesz wybrać pojedynczych uprawnień. Hulldown sprawdza identyfikator gracza i pobiera stan portfela, status i datę wygaśnięcia konta premium, listę pojazdów w garażu i rezerwy osobiste. Nie pobiera kontaktów, prywatnych danych klanu, postępów w misjach ani informacji o powiązaniu telefonu z kontem.

Ograniczenie listy pobieranych danych nie zmniejsza uprawnień samego tokenu. Jeśli nie chcesz udzielić pełnej zgody widocznej na stronie WG, anuluj logowanie. Nadal możesz ręcznie śledzić saldo.

## Jak czytać dane w Ekonomii

[Profil WG](https://developers.wargaming.net/reference/eu/wot/account/info/) podaje status premium i datę wygaśnięcia. [Konto premium WoT i konto premium Wargaming](https://worldoftanks.eu/en/news/general-news/premium-account/) to odrębne produkty. Jeśli WG nie potwierdzi statusu, Hulldown może pokazać datę bitwy, w której gra zastosowała premię do kredytów. Sprawdza tylko ostatnią pełną powtórkę bitwy losowej z ostatnich 30 dni. Informacja o premii pochodzi z powtórki i pozostaje w historii bitwy. Aktualny termin sprawdzisz w grze.

Portfel wskazuje czołg z garażu z najwyższym średnim zyskiem netto na bitwę i rezerwę na kredyty, jeśli jest dostępna. Do rekomendacji i prognozy celu potrzeba co najmniej pięciu pełnych raportów z bitew losowych danym pojazdem z ostatnich 30 dni oraz dodatniej średniej. Garaż pokazuje średnią na bitwę i sumę kredytów netto z ostatnich 30 dni. Pojazdy są uporządkowane według sumy. Kliknij wynik, aby otworzyć raport. Rezerwę włącz w grze. Wyniki bitew mogą już uwzględniać premie, dlatego aplikacja nie dolicza ich ponownie.

Nazwy pojazdów pochodzą z katalogu WG, lokalnego katalogu lub raportów pasujących do identyfikatora czołgu. Listy i liczniki pomijają pojazdy i rezerwy bez rozpoznanej nazwy.

## Co pozostaje na komputerze

| Tryb | Co dzieje się po zamknięciu aplikacji |
|---|---|
| Domyślny | Hulldown przechowuje token w pamięci. Prosi WG o sesję na 24 godziny. Przy zwykłym zamknięciu próbuje ją unieważnić. Ponowne otwarcie wymaga logowania. |
| Zapamiętanie na tym urządzeniu | Hulldown prosi WG o sesję na 7 dni. Zapisuje ją w zaszyfrowanym pliku `wg-session.bin`, jeśli system udostępnia bezpieczny magazyn. Gdy zapis jest niemożliwy, połączenie pozostaje tymczasowe. |

Portfel, lista pojazdów i rezerwy są trzymane w pamięci. W bazie pozostają Twoje cele, kwoty docelowe, ręcznie podane saldo i lokalna historia bitew. Nowy cel korzystający z portfela WG nie zapisuje pobranego salda. Po odłączeniu wróci wcześniejsze ręczne śledzenie. Jeśli go nie było, wpisz saldo lub ponownie połącz konto.

Historia salda jest domyślnie wyłączona. W sekcji **Saldo** w **Ekonomii** możesz włączyć lokalny zapis salda kredytów i czasu synchronizacji. Dane są przypisane do konta i regionu. Trafiają do niezaszyfrowanej bazy `cache.db`. Odczyty sprzed ostatnich 30 dni kalendarzowych są usuwane przy otwarciu bazy, odczycie historii lub zapisaniu nowego salda. Odłączenie konta wstrzymuje zapis. Ponowne połączenie go wznawia. Opcja **Wyłącz i usuń historię** działa również po odłączeniu. Usuwa odczyty tego gracza i wyłącza zapis bez zmiany celów i raportów bitew. Wcześniejsze kopie zapasowe mogą nadal zawierać te dane.

Do synchronizacji Hulldown korzysta z oficjalnego API WG. Gra może być zamknięta. Integracja nie czyta pamięci gry, nie steruje klientem i nie przechwytuje jego ruchu.

## Diagnostyka połączenia

Otwórz **Ustawienia**, wybierz **Diagnostyka** i podejrzyj raport. Wiersz **Ostatni problem z kontem WG** pokazuje ostatnie ostrzeżenie lub błąd w zapisanej historii. Sprawdź jego datę i numer operacji. Po udanym ponownym logowaniu wcześniejszy błąd może nadal być widoczny. Sekcja usług sieciowych rozróżnia m.in. niezgodność gracza, przekroczenie czasu, problem z otwarciem przeglądarki, błąd magazynu kluczy i brak potwierdzenia wylogowania. [Lista kodów diagnostycznych](diagnostics.md#developer-checks) opisuje również wyniki testu unieważnienia tokenu.

## Odłączenie i sytuacje awaryjne

- W **Ustawieniach** wybierz **Odłącz konto WG**. Połączenie lokalne i sesja w przeglądarce to oddzielne rzeczy. Na wspólnym komputerze wyloguj się także z witryny WG.
- Po udanym wylogowaniu Hulldown jednokrotnie sprawdza w oficjalnym API, czy dotychczasowy token pozwala jeszcze odczytać saldo kredytów. Aplikacja nie zapisuje ani nie wyświetla kwoty z tego testu. Jeśli WG od razu zgłosi nieważny lub wygasły token, dodatkowe sprawdzenie jest zbędne.
- Zielony komunikat oznacza, że WG zgłosiło nieważny lub wygasły token. Jeśli brakuje potwierdzenia albo WG nadal udostępnia prywatne dane, otwórz **Zarządzanie kontem** na stronie Wargaming i zakończ sesję aplikacji w sekcji **Sesje**. Sama odmowa HTTP 401 nie potwierdza unieważnienia.
- Jeśli widzisz komunikat o braku dostępu do magazynu kluczy, odblokuj go lub usuń zapisaną sesję. Jeśli usunięcie się nie udało, plik może nadal istnieć. Sprawdź sesje również po stronie WG.
- **Jeżeli komuś przekazano adres powrotny lub plik sesji**, odłącz konto. Wejdź samodzielnie do zarządzania kontem na stronie Wargaming, sprawdź sekcję **Sesje** i zakończ dostęp aplikacji. Zrób to również po nieudanym wylogowaniu bez internetu lub w razie wątpliwości po przerwanym logowaniu.
- Do zgłoszenia błędu wystarczą wersja aplikacji, system, region, godzina i widoczny komunikat. Nie wysyłaj hasła, kodu, linku logowania, pliku sesji, bazy danych, zapisu ruchu sieciowego ani zrzutu ekranu z paskiem adresu. Przed wysłaniem raportu przeczytaj jego treść.

[Szczegóły techniczne i plan testów](wargaming-security.md) · [Autoryzacja w dokumentacji Wargaming](https://developers.wargaming.net/reference/na/wot/auth/login/?language=en) · [Dane prywatne konta](https://developers.wargaming.net/reference/eu/wot/account/info/)
