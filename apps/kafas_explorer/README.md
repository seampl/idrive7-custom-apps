# KAFAS Explorer 0.1.11

Aplikacja eksperymentalna, oddzielna od Cockpit+, Speed Limit i Cluster Info. Nie koduje sterowników, nie wysyła poleceń sterujących pojazdem i nie uruchamia się automatycznie.

1. Otwórz aplikację i wybierz **Scan and start recording** przed ruszeniem lub poproś pasażera o uruchomienie.
2. Rejestrator automatycznie skanuje katalog, jeśli nie jest dostępny. Zapisuje katalog BMW SOME/IP (wszystkie nazwy pól i dopasowania), surowe wartości z GapVehicleAhead, DisplayDataServer, prędkość i stan auta. W tej wersji nie znamy jeszcze właściwych sygnałów znaków. Nie wszystkie usługi są dostępne w każdym samochodzie.
3. Przy pierwszym przejeździe pozostaw aplikację otwartą. Nie dotykaj iDrive podczas jazdy. Zapamiętaj trasę i znaki, albo poproś pasażera o zanotowanie czasu/znaku.
4. Pasażer może wybrać **Stop recording**, potem **Export encrypted via ntfy** podczas jazdy. Zeskanuj QR i pobierz plik JSONL na telefonie. W razie problemu wybierz **Copy last log to USB**. Jeżeli przeglądarka nie pozwala pobrać zaszyfrowanego pliku bezpośrednio, strona udostępnia awaryjny wariant ręcznego pobrania i odszyfrowania.
5. Przekaż plik do analizy prywatnie, nie publikuj zdjęcia QR: zawiera klucz odszyfrowania.

JSONL: rekord session (UTC, ID sesji, manifest i katalog), signal (UTC, ms od startu, interfejs, pole, wartość bez interpretacji), subscription i end. Limit: 30 minut lub 4 MiB na sesję, minimalny odstęp próbek danego sygnału 200 ms. Zatrzymanie na końcu gotowości do jazdy albo zamknięciu aplikacji. Najnowsza i poprzednia sesja zachowane na MGU. Nie zbiera dedykowanych danych GPS ani VIN; surowe sygnały mogą zawierać dodatkowe informacje, więc przejrzyj raport przed udostępnieniem.

Eksport sieciowy odbywa się wyłącznie po kliknięciu przycisku: AES-256-GCM, losowy klucz i IV, zaszyfrowany plik przesyłany HTTPS na ntfy.sh (zewnętrzny relay; plik tymczasowy, zwykle 3 h). Klucz tylko w fragmencie URL QR, bez przesyłania go do serwera. Statyczna strona GitHub Pages odszyfrowuje lokalnie w Safari. Bez automatycznego wysyłania logów. Test rzeczywistego pobrania z relay i renderowania na MGU pozostaje do wykonania.

0.1.2: eksport kompresuje log przed szyfrowaniem i dzieli zaszyfrowany plik na części maksymalnie 1 800 000 bajtów. Współpracuje z zapisanymi logami 0.1.0/0.1.1. Pobranie rekonstruuje komplet części i sprawdza uwierzytelnienie AES-GCM. W razie braku DecompressionStream pobierany jest JSONL.GZ. Odczyt prędkości co 2 s zapobiega fałszywemu anulowaniu eksportu na postoju. Komunikat błędu zawiera przyczynę.

0.1.3: na podstawie katalogu z pierwszego nagrania dodano odczyt TrafficSignDisplayControl, FASuS, DisplayDataServer2, DisplayForesight, statusForesight, displayLaneMarkings oraz DataFrontVehicleExtended. Wszystkie pola są tylko do odczytu i opcjonalne. Definicja interfejsu nie dowodzi aktywności dostawcy. Rejestrator zapisuje zmiany danych semantycznych, pomija powtarzalne liczniki transportowe i zapisuje próbkę kontrolną co 10 s; prędkość i odstęp próbkuje najwyżej raz na sekundę. Zapisuje oryginalną strukturę wartości i liczniki zdarzeń per pole. Bez zmian mechanizmu eksportu.

0.1.4: Scan and start recording automatycznie skanuje katalog, jeśli nie jest jeszcze dostępny, i rozpoczyna pasywną rejestrację. Usunięto własną blokadę prędkości dla Scan i Start; Stop pozostaje dostępny podczas nagrywania. Obsługa przez pasażera lub przed ruszeniem. W wersji 0.1.4 eksport QR/USB był jeszcze ograniczony do postoju. Bez zmian limitów, subskrypcji i formatu danych.

0.1.5: eksport ntfy i ekran QR dostępne dla pasażera również podczas jazdy. Bez anulowania wysyłania przy zmianie prędkości. Eksport USB pozostaje na postoju. Fabryczne ograniczenia HMI bez zmian.

0.1.6: katalog zapisuje dostępne nazwy instancji usług; dla opcjonalnych usług znaków i asysty rejestrator próbuje maksymalnie trzy instancje z katalogu (najpierw 1, jeżeli istnieje). Dodatkowo rejestruje faktyczną dostępność providerów, pola obecne w zainstalowanej konfiguracji SOME/IP oraz wynik odczytu GET. Odczyty tylko dla zadeklarowanych pól z getterem, pojedynczo, najczęściej co 20 s dla danego pola; wyłącznie w trakcie nagrania. Dodano statusy konfiguracji FAS/SLI. Brak zmian w obsłudze i eksporcie telefonu, brak zapisu do ECU.

0.1.7: odczyt tylko do odczytu DisplayDataServer.codingData (SliCodingData, flagi aktywacji prezentacji znaków) i opcjonalnego functionAvailabilityDriverAssistance. Odczyt konfiguracji ma priorytet; po błędzie GET ponowienie najwcześniej za 90 s, żeby nie zajmować usługi kolejnymi timeoutami. W metadanych zapis nazw kluczy wygenerowanej konfiguracji zamiast wnioskowania o notifierze na podstawie nazwy z katalogu. Nie zmienia kodowania, ustawień ani oprogramowania sterowników.


## Test UDS na postoju (0.1.8)

1. Zatrzymaj samochód, włącz zapłon, zabezpiecz pojazd. Na czas próby zatrzymaj inne aplikacje odczytujące UDS (np. pomiary temperatur EGS/DME), aby nie konkurować o TASU.
2. Otwórz KAFAS Explorer i poczekaj na **ECU probe: ready**. Wybierz **Read KAFAS ECU (parked)**. To oddzielne nagranie: zachowuje poprzedni log tak jak zwykłe Scan and start recording. Nie uruchamia pasywnego skanowania SOME/IP.
3. Po zakończeniu zobaczysz liczbę poprawnie zdekodowanych odpowiedzi, status SLI i wariant KAFAS, o ile zostały odczytane. Eksportuj log przez **Export encrypted via ntfy** (QR) lub USB. Przy błędzie również eksportuj log.
4. Adres 0x5D pochodzi z mapy rzeczywistego G20 w kit/runtime/ecus.js. Odczyt F150 zapisuje indeks SGBD, nie przesądza o zgodności egzemplarza z wersją KAFAS04.prg. Następne DIDs: D374, D807, D6BC, 4046, 4004, 40A2, 40A4, E47A, zgodnie z tabelą SG_FUNKTIONEN w dostarczonym PRG. Dane 40A2/40A4 w wersjach 0.1.8–0.1.10 były zachowywane jako surowe odpowiedzi. E47A oznacza średnie odległości powtarzania znaków, nie bieżącą prędkość.
5. Jedna sekwencja po ręcznym naciśnięciu, najwyżej 18 pojedynczych fizycznych żądań (17 odczytów 0x22 i jeden odczyt 0x19 02 0C od wersji 0.1.11). Ścisła lista żądań i adresu, blokada innych usług UDS, bez ponawiania zajętego transportu, timeoutów oraz bez zmiany sesji. Wiadomości nie są wysyłane przy braku aktualnej prędkości 0 km/h, niewłaściwym stanie zapłonu lub po zamknięciu ekranu. Po przerwaniu zostaje poczekanie na już rozpoczęty odczyt; następne nie są wysyłane. Brak autostartu i trwałych zmian sterowników.

Log ma captureMode=uds-probe oraz wpisy uds_start, uds_transport, uds_result (request, raw, status, długości, NRC, opcjonalne decoded), uds_cancel i uds_summary. Dekodowanie tylko przy zgodnej długości, z nieznanymi kodami oznaczonymi jako Unknown. Status SLI z D374 to konfiguracja funkcji, nie rozpoznany znak. Danych nie używamy jeszcze w Speed Limit.

## Pasywne nagranie znaków i metadanych kamery (0.1.9)

Po **Scan and start recording** log zawiera inwentarz dostępnych lokalnych interfejsów sieciowych (nazwa, typ, stan). Jeśli MGU już udostępnia aktywny interfejs SocketCAN i narzędzie candump, aplikacja uruchamia wyłącznie nasłuch standardowego identyfikatora 0x287 wskazanego przez opis komunikacji KAFAS–KOMBI w dostarczonym KOMBSP18.prg. Bez ustawiania interfejsu, zmiany jego stanu, wysyłania ramek ani nasłuchu pozostałych identyfikatorów. Surowe ramki nie są jeszcze dekodowane: maksymalnie jedna próbka na 200 ms na interfejs, do 1500 zapisanych ramek lub 30 000 odebranych, z ograniczeniem rozmiaru/czasu całej sesji. Log podaje też brak interfejsu/narzędzia, błędy uruchomienia i podsumowanie nasłuchu. Brak ramek na MGU nie oznacza braku komunikacji w samochodzie.

Dodano opcjonalne odczyty statusu i konfiguracji usług CameraProxy, CameraPlayer, DasVideo, VideoBuffer, ArCamControl, CalibrationInformationADFrontCameraMain oraz DisplayEfficiencyTrainer. Nie uruchamiamy strumienia, nie zapisujemy obrazu i nie zakładamy, że usługi dotyczą KAFAS. Dostępność oraz rzeczywiste wartości muszą zostać sprawdzone na konkretnym MGU.

KAFAS04.prg definiuje procedurę _GET_EYEQ_IMAGE (RID F023, UDS RoutineControl 31) z wyborem kamery. Wynik zawiera stan wykonania, nie obraz. Firmware zawiera definicje RAW12, obszaru 1280 × 960 i wewnętrznych ścieżek PGM; nie potwierdzono transportu obrazu do MGU. Procedura F023 nie jest wywoływana. Bez zmiany trybu, konfiguracji lub firmware KAFAS.

Najpierw na postoju wykonaj i wyeksportuj osobny log **Read KAFAS ECU (parked)**. Następnie rozpocznij pasywne nagranie, wykonaj krótki przejazd z kilkoma znanymi znakami i wyeksportuj drugi log po zatrzymaniu. Pasażer może zapisać czas i treść znaku; kierowca nie obsługuje aplikacji podczas jazdy. Nie używamy testowych danych jako źródła prezentacji ograniczeń prędkości.


## Eksport 0.1.10

Ekran główny pokazuje typ (ECU lub Sensors) i identyfikator najnowszego oraz poprzedniego logu. Wybierz eksport najnowszego, poprzedniego albo obu. Połączony JSONL zawiera dwa kompletne rekordy session i wszystkie ich wpisy w kolejności od starszej sesji; limit łączny wynosi 4 MiB. Jeśli przekroczy limit, można wyeksportować każdy osobno. Nagrania pozostają dwa, więc trzeci test zastępuje najstarszą sesję. Nie ma zmiany diagnostyki ani limitów nagrywania. Każdy QR ma odrębny adres strony (losowy parametr niebędący kluczem) i etykietę sesji; klucz nadal znajduje się wyłącznie w fragmencie URL. Zapobiega to otwarciu poprzedniej strony z odszyfrowanym logiem przez nawigację zmieniającą wyłącznie hash.

## Rozszerzony odczyt 0.1.11

W tym samym teście na postoju dodano osiem odczytów DID na podstawie KAFAS04.prg i jeden odczyt pamięci błędów. Dotychczasowe dziewięć zapytań zachowano.

| DID / żądanie | Dane |
|---|---|
| 406B | Stan wykonania ASW |
| 4119 | Stan EyeQ |
| 41F3 | Inicjalizacja MCU/EyeQ, docelowy tryb uruchomienia, surowa wartość ekspozycji |
| 40A5 | Stan komponentu RoadDescriptionLegacyConstructor |
| 4202 | Stan AURIX |
| 19 02 0C | Kody błędów pending/confirmed, surowe bajty statusu, opisy wybranych kodów SWT/kodowania |
| 1802 | Liczba fizycznych portów i stan linków Ethernet |
| 6FFD | Liczniki ruchu sieciowego (nie obraz ani treść ramek) |
| F101 | Surowy aktualny SVK oprogramowania |

40A2, 40A4 i 40A5 dekodują wersję komponentu, surowe liczniki i osobne flagi poprawności/odbioru danych oraz kodowania na podstawie tabel RES i TAB_UFM_DATA. Wartość 0xFFFFFFFF pozostaje surowa; nie zakładamy jednostki czasu ani znaczenia wartości specjalnych. Wskazania dotyczą poszczególnych komponentów i nie potwierdzają rozpoznania znaku ani ogólnej poprawności kodowania. Nieznane DTC są zapisywane z kodem/status byte, bez domyślania się opisu. DTC nie są kasowane. F101 pozostaje surowy; pojemność odpowiedzi ograniczona do 4092 bajtów danych. Nowe odpowiedzi wymagają weryfikacji na docelowym ECU.

Bez zmian w przechwytywaniu pasywnym, eksporcie, Speed Limit i pozostałych aplikacjach. Nadal bez zmiany sesji, zapisu, sterowania lub uruchamiania strumienia obrazu.
