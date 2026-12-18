# KAFAS Explorer 0.1.7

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
