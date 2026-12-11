# Bliźniak Budowy 4D (CONST.)

Lekki, przeglądarkowy cyfrowy bliźniak budowy (4D Digital Twin) zoptymalizowany pod urządzenia mobilne i komputery stacjonarne. Aplikacja umożliwia wizualizację harmonogramu z MS Project w przestrzeni 3D, symulację postępu w czasie oraz szybki audyt odchyleń na podstawie raportów CSV przesyłanych z placu budowy.

**Koncepcja i realizacja:** Artur Wierzbicki

---

## Główne funkcjonalności

* **Wizualizacja 3D i 4D (Three.js):**
  * Bryły czterech obiektów (Budynki A, B, C, D) rosnące pionowo wraz z postępem prac budowlanych.
  * Zestaw **6 chronologicznych słupków branżowych** przy każdym budynku: *Projektowanie* (niebieski), *Budowlane* (szary), *Technologiczne* (pomarańczowy), *Elektryczne* (żółty), *Rozruch zimny* (cyjan) oraz *Rozruch gorący* (czerwony).
  * Sygnalizacja kluczowych kamieni milowych: zmiana koloru placu budowy na zielony po uprawomocnieniu Pozwolenia na Budowę (`17.07.2027`), zasilenie linii energetycznej oraz opadające sfery statusu końcowego z sygnalizacją dźwiękową (Web Audio API).
* **Bezpieczny audyt raportów CSV (Plan vs Rzeczywistość):**
  * Plan bazowy (`BASELINE_DATA`) jest wbudowany na stałe i nigdy nie ulega nadpisaniu.
  * Pliki raportowe od kierownika budowy wczytywane są wyłącznie w pamięci RAM (`REPORT_DATA`) i łączone po unikalnym kluczu `Identyfikator_GUID`.
  * Automatyczne wykrywanie odchyłek na wybraną *Datę raportu*: brak startu w terminie, opóźnienia procentowe, przekroczenie terminu końcowego, ścieżka krytyczna oraz zmiany zakresu (`[NOWE ZADANIE]` i `[WYKREŚLONE]`).
* **Analiza Krzywej S (S-Curve):**
  * Interaktywny wykres porównujący narastający plan bazowy (zielona krzywa) z wykonaniem rzeczywistym z pliku CSV (czerwona krzywa) na tle aktualnej daty (niebieska linia).

---

## Struktura pliku CSV (Mapa eksportu z MS Project)

Aby wygenerować poprawny raport z MS Project (`Plik -> Zapisz jako -> CSV`), należy użyć separatora **średnik (`;`)** oraz wyeksportować następujące kolumny (z nagłówkami):

| Nagłówek w CSV | Pole w MS Project | Rola w aplikacji |
| :--- | :--- | :--- |
| `Identyfikator_GUID` | Identyfikator GUID | **Klucz główny** łączący raport z planem bazowym. |
| `Id` | Identyfikator (ID) | Bieżący numer wiersza z pliku MS Project. |
| `SPP` | SPP (WBS) | Przypisanie zadania do budynku (`5.2`–`5.5`) i branży. |
| `Nazwa` | Nazwa zadania | Opis wyświetlany na karcie szczegółów budynku. |
| `Wykonano_Procentowy` | % ukończenia | Rzeczywisty postęp prac raportowany przez kierownika. |
| `Krytyczne` | Krytyczne (`Tak`/`Nie`) | Oznaczenie zadań na ścieżce krytycznej. |
| `Rozpoczęcie` | Rozpoczęcie | Data startu zadania (`DD.MM.YYYY`). |
| `Zakończenie` | Zakończenie | Data zakończenia zadania (`DD.MM.YYYY`). |

---

## Instrukcja szybkiego użycia (dla Menedżera)

1. **Symulacja 4D (Plan):** Użyj dolnego suwaka osi czasu lub przycisku **Start 4D**, aby prześledzić planowany przebieg inwestycji od `11.12.2026` do `11.11.2028`.
2. **Weryfikacja raportu z budowy:**
   * Ustaw **Datę raportu** w górnym pasku.
   * Kliknij **Wgraj raport CSV** i wskaż plik otrzymany od kierownika budowy.
   * Kliknij w budynek oznaczony ikoną ostrzegawczą (`!`), aby otworzyć listę opóźnień i zmian w harmonogramie.
   * Kliknij plakietkę **Postęp całości: XX%**, aby otworzyć wykres **Krzywej S**.
3. **Powrót do planu:** Kliknij **Wyczyść raport / Wróć do planu**, aby usunąć dane tymczasowe z pamięci przeglądarki.
