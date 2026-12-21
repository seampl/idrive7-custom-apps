# Polska offline • Speed Limit PL 1.0.46

Włącz wyświetlanie na zegarach i ostrzeżenia w ustawieniach. TomTom jest opcjonalny. Ostrzeżenie OPP dotyczy wjazdu. Aplikacja nie oblicza średniej na odcinku. Dane OSM nie wskazują bieżącego stanu urządzeń.



503852 różne identyfikatory dróg OSM z limitem liczbowym w przynajmniej jednym obsługiwanym kierunku. 28782 kafle, ładowanie na żądanie. Po kompresji 31622420 bajtów łącznie dla pięciu map. Suma OSM i Lufop nie jest liczbą unikalnych kamer. Baza OSM PL zawiera 434 urządzenia stałe oraz 230 kierunkowych wjazdów OPP. Wybrano relacje enforcement=average_speed przypisane do CANARD lub oznaczone referencją SLA.O. z pominięciem 21028506 (rola disused) i 6696787 (brak geometrii wjazdu). Współrzędne w opp.csv pochodzą z ról from/to. Kierunek z geometrii początku sekcji. Bez weryfikacji aktywności urządzeń w czasie rzeczywistym.


## Budowanie

Standardowy build łączy poland.pack.part0 i part1, sprawdza SHA-256 i zapisuje poland.pack w pakiecie. Test po kompilacji uruchom z katalogu repozytorium poleceniem `node kit/tools/poland/verify.js dist/speed_limit/source/javascript`.

## Aktualizacja

W pustym katalogu umieść poland.osm.pbf z Geofabrik (20.12.2026, MD5 3738f9e36dea9a27e5e4bec3765ef153). Użyj Pythona 3 z osmium i uruchom kolejno skrypty z tego folderu przez pełne ścieżki w kolejności roads.py, tiles.py, oppread.py, sections.py, gaps.py, opp.py. Używaj tylko własnego pośredniego roads.bin. Sprawdź ręcznie geometrię A1 i brakujące relacje w opp.py, daty w tiles.py oraz NOTICE. Podziel poland.pack po 7000000 bajtów na dwie części, zaktualizuj ich wspólną sumę w build.py. Zapisz zawartość cams.json jako eksport module.exports w poland_data.js, odśwież opp.csv oraz oczekiwaną liczbę wjazdów w verify.js. Dane © OpenStreetMap contributors, ODbL 1.0, https://www.openstreetmap.org/copyright
