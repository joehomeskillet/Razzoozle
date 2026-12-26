# Release 9 · Aufträge an Klassen

Stand 26.12.2026. Dieses SDD löst den [Entwurf vom 28.07.2026](2026-07-28-schuelerportal-und-zuweisung.md) ab. Die Konsole nutzt ihre bestehenden Bausteine, die Kinderseite die bestehende Emoji-PIN-Eingabe und die Solo-Spielfläche.

## Ziel und Umfang

Eine Lehrperson teilt eine feste Fassung eines Quiz an genau eine aktive Klasse mit mindestens einem aktiven Kind aus. Der Link öffnet eine Seite mit Namen und PIN-Eingabe. Kinder setzen unterbrochene Versuche auf demselben oder einem anderen Gerät fort. Nach jeder gespeicherten Antwort sehen sie das Urteil. Die Lehrperson sieht alle abgeschlossenen Versuche. Für die Auswertung zählt der beste Versuch, bei gleicher Punktzahl der spätere.

Für Release 9 ist kein Altbestand an Aufträgen zu übernehmen. Die Klassenmitgliedschaft und die bestehende PIN genügen. Freies Solo, Üben, Lernmodus und Live-Spiele behalten ihre bestehenden Datenpfade. Die Auftragsseite nutzt ihre eigenen Routen. Nur freies Solo, Üben und Lernmodus erhalten zusätzlich die Sperre je Quiz.

## Daten und Berechtigungen

- Migration `db/migrations/030_class_assignments.sql` ergänzt Aufträge um `class_id`, `class_name`, `quiz_subject`, `questions`, `max_score`, `closes_at`, `max_attempts` (1–20 oder unbegrenzt) und `show_solutions` (Standard ein). `class_id` wird beim Löschen der Klasse auf null gesetzt. Klassenname, Quiztitel und Fragen bleiben als Abbild erhalten. Das Maximum beträgt 1000 Punkte pro bewerteter Frage. Spätere Änderungen am Quiz ändern dieses Abbild nicht. Konsole und CSV bleiben auch nach dem Löschen der Klasse verfügbar.
- Der Fremdschlüssel `assignments_quiz_id_fkey` schützt das Quiz mit `ON DELETE RESTRICT`. Nur eine Verletzung dieses benannten Fremdschlüssels (23503) liefert beim Quiz-Löschen `errors:assignments.hasAssignments`. S1 passt die Test-Fixtures in `tests_solo_score.rs` und `db/tests_classes_bulk.rs` an, die Quizze direkt löschen.
- `assignment_attempts` hält je Versuch ID, Kind, Auftrag, feste Versuchsnummer, Start- und Abgabezeit sowie Antworten, Urteil und Punktesumme. Die Kombination aus Auftrag, Kind und Nummer ist eindeutig. Ein Teilindex erlaubt je Auftrag und Kind höchstens eine Zeile ohne `submitted_at`. Antworten werden in der Form des Bewerters gespeichert. Bei Reihenfolge-Fragen enthält die Eingabe die festgehaltenen Element-IDs auch nach einem Serverneustart. Urteil und Punkte bleiben getrennt. Bei unbewerteten Fragen sind beide null.
- `assignment_access` hält je Kind und Auftrag Token-Hash, Ablauf, Anmeldezeit, Hash der PIN zur Anmeldung, Beitrittszeit der Mitgliedschaft (`joined_at`), Fehlversuche und Sperrende. Je Kind und Auftrag gibt es höchstens einen gültigen Zugang. Anmeldung und neu gespeicherte Antwort setzen dessen Ablauf auf 120 Minuten. Eine Wiederholung einer bereits gespeicherten Antwort verlängert ihn nicht.
- Lehrkräfte sehen und ändern ausschliesslich ihre eigenen Aufträge, Admins alle. Bei einer fremden ID gilt 404 `not_found` wie bei einer fehlenden ID. Das gilt auch für die Kollision mit einer fremden ID beim Erstellen. Die Liste filtert bereits bei der Abfrage. Beim Erstellen gelten zudem die vorhandenen Quiz-Zugriffsregeln. `owner_id` stammt aus der Anmeldung.
- Kinder brauchen eine aktive Klasse, ein aktives Kind und eine aktuelle Mitgliedschaft. Bei geschützten Routen müssen Token, Ablauf, aktuelle PIN und Zugehörigkeit seit spätestens der Anmeldung passen. Entfernen aus der Klasse widerruft den Zugang, auch nach erneutem Hinzufügen. Das Hinzufügen zu einer weiteren Klasse ändert die bisherige Mitgliedschaft nicht. PIN-Wechsel entzieht bestehende Zugänge sofort. Deaktivierte oder ausgeschiedene Kinder verschwinden aus der Namensliste. Ihre bisherigen Versuche bleiben für die Konsole erhalten. Löschen eines Kindes oder Auftrags löscht dessen Zugänge und Versuche per Fremdschlüssel-Kaskade.

## Sperren und Frist

Die Tabelle gibt die Reihenfolge für alle Transaktionen vor. Jeder Weg überspringt die Zeilen, die er nicht braucht.

| Rang | Zeile | Kinderwege | Schreibende Gegenwege |
|---|---|---|---|
| 1 | Klasse | `FOR SHARE` | Klasse ändern oder löschen zuerst `FOR UPDATE` |
| 2 | Auftrag | `FOR SHARE` | Ändern, schliessen und löschen `FOR UPDATE` |
| 3 | Kind | `FOR SHARE` | Deaktivieren, PIN erneuern und löschen zuerst am Kind. Sammellöschung sperrt die Kinder in aufsteigender ID |
| 4 | Mitgliedschaft | `FOR SHARE` | Entfernen aus der Klasse. Sammellöschung sperrt Mitgliedschaften nach den Kindern |
| 5 | Zugang und PIN-Zähler | `FOR UPDATE`, bei Bedarf Zeile anlegen | Entsperren unter derselben Zeilensperre |
| 6 | Versuch | `FOR UPDATE` | Sammellöschung greift erst nach den Mitgliedschaften auf Versuche zu |

Quiz-Löschen verwendet den Fremdschlüssel. Ein paralleles Erstellen und Löschen endet entweder mit Quiz und Auftrag oder mit gelöschtem Quiz und 404 beim Erstellen. Die Klassen- und Kind-Löschwege erhalten in S1 die nötigen Sperren. Tests erzwingen beide Rennen mit einer wartenden Transaktion und Zeitgrenze. Bei Postgres `40P01` wiederholt der Kinderweg die Transaktion einmal.

Nach Erhalt aller nötigen Sperren erfasst jede Transaktion genau einmal `clock_timestamp()`. Sie verwendet diesen Zeitpunkt für sämtliche Entscheidungen, Zeitstempel und Fristvergleiche. Der Auftrag ist bis ausschliesslich `closes_at` offen. Ohne Frist bleibt er offen, bis die Lehrperson ihn schliesst. «Jetzt schliessen» setzt die Frist auf den erfassten Zeitpunkt. Wartet eine Antwort auf diesen Schreibweg, prüft sie erst nach dem Warten und wird abgelehnt. Gewinnt die Antwort die Sperren, wird sie vorher gespeichert. Fristentscheidungen verwenden weder den Transaktionsbeginn noch die Browserzeit.

## Zustände und Vorrang

| Gegenstand | Zustand | Bedingung |
|---|---|---|
| Auftrag | `unavailable` | Klasse fehlt oder ist inaktiv. Geht dem Friststatus vor |
| Auftrag | `closed` | Frist erreicht, einschliesslich manuellem Schliessen |
| Auftrag | `open` | Klasse aktiv und Frist in der Zukunft oder leer |
| Versuch | offen, leer | Keine Abgabe, Frist offen, keine gespeicherte Antwort |
| Versuch | offen, beantwortet | Keine Abgabe, Frist offen, mindestens eine gespeicherte Antwort |
| Versuch | ausdrücklich abgegeben | `submitted_at` gesetzt. Bleibt auch nach Verlängern endgültig |
| Versuch | zur Frist endgültig, beantwortet | Frist erreicht und mindestens eine Antwort. Ergebnis verwendet die Frist als Abgabezeit. Beim Verlängern wird dieselbe Zeile wieder offen |
| Versuch | zur Frist endgültig, leer | Frist erreicht und keine Antwort. Zählt als «Nicht begonnen», liefert kein Ergebnis und verbraucht keinen Versuch. Beim Verlängern lässt sich die Zeile fortsetzen |
| Kind | `submitted` · Abgegeben | Mindestens ein endgültiger Versuch mit Ergebnis |
| Kind | `started` · Begonnen | Kein Ergebnis und ein offener Versuch mit Antwort |
| Kind | `not_started` · Nicht begonnen | Weder Ergebnis noch offener Versuch mit Antwort |

Die Frist beendet Versuche rechnerisch. Sie setzt kein `submitted_at`. Das Startlimit zählt ausdrücklich abgegebene Versuche. Eine wieder geöffnete Zeile kann auch dann fortgesetzt werden, wenn das Limit inzwischen gesenkt wurde. Eine Senkung verhindert neue Zeilen nach Ausschöpfen des Limits. Eine deaktivierte oder gelöschte Klasse sperrt die Kinderwege, ändert jedoch die berechnete Abgabezeit nicht.

| Weg | Reihenfolge nach Sperren und Prüfung der Berechtigung |
|---|---|
| `login` | Sperre prüfen, PIN vergleichen, Zähler fortschreiben oder zurücksetzen und neues Token ausgeben. Der Fehlversuch, der eine Sperre auslöst, antwortet bereits mit `locked` und der Wartezeit. Dann `outcomes`, offenen Versuch und `review` lesen. Zuletzt `canStart` und `blockedReason` bestimmen |
| `attempt` | Einen fortsetzbaren Versuch zurückgeben. Ist die Frist erreicht, folgt 409 `closed`. Ist das Limit erreicht, folgt 409 `attempt_limit`. Sonst Zeile mit der höchsten bisherigen Nummer plus eins anlegen |
| `answer` | Fehlender oder fremder Versuch: 404 `attempt_not_found`. Danach hat eine schon gespeicherte Antwort auf dieselbe Frage Vorrang: 200 `stored: true` mit dem ersten Urteil. Dann ausdrückliche Abgabe: 409 `attempt_submitted`. Danach abgelaufene Frist: 409 `assignment_closed`. Sonst Eingabe prüfen, bewerten und mit `stored: false` bestätigen |
| `submit` | Fehlender oder fremder Versuch: 404 `not_found`. Schon abgegeben: 200 mit gespeichertem Ergebnis. Frist erreicht und Antworten vorhanden: 200 mit Ergebnis zur Frist. Frist erreicht und leer: 409 `assignment_closed`. Offen und leer: 409 `attempt_empty`. Sonst Abgabezeit setzen und Ergebnis liefern |
| `logout` | Gültigen Zugang widerrufen. Die Antwort lautet immer 204, auch ohne gültiges Token |
| Erstellen | Quiz und Klasse prüfen, Fragenabbild mit der Kennung des Dialogs einfügen. Eine Wiederholung mit derselben Kennung, demselben Quiz und derselben Klasse liefert den bestehenden Auftrag unverändert, auch wenn Frist, Limit oder Lösungsfreigabe inzwischen anders sind. Ein anderes Quiz oder eine andere Klasse desselben Eigentümers ergibt 409 `id_conflict` |
| Ändern und schliessen | Auftrag sperren und Felder aktualisieren. `closeNow: true` schliesst `deadline` in derselben Anfrage aus |
| Löschen und entsperren | Auftrag samt Zugängen und Versuchen in einem Schritt löschen oder Zähler und Sperre eines Kindes zurücksetzen |

Bei geschützten Kinderrouten antworten fehlender, ungültiger, abgelaufener, ersetzter, widerrufener und abgemeldeter Zugang byte-gleich mit `401 {"error":"login_required"}`. Diese Prüfung kommt vor den fachlichen Versuchsfehlern. Bei der Anmeldung antworten falsch, unbekannt, inaktiv, aus der Klasse entfernt und Auftrag nicht verfügbar einheitlich mit `403 {"error":"invalid"}`. Eine unbekannte Auftrags-ID ergibt 404.

Der PIN-Zähler ist dauerhaft und zählt nur Fehler pro Kind und Auftrag. Fehler 5–9 sperren je 60 Sekunden, ab Fehler 10 je 300 Sekunden. Während der Sperre erfolgt kein PIN-Vergleich, auch eine richtige PIN wartet. Die Antwort trägt `Retry-After` und `retryAfterSeconds` in Sekunden. Richtige PIN und Entsperren setzen den Zähler zurück. Es gibt keine IP-basierte Anmeldesperre. Eine Sperre ist wiederholt auslösbar, betrifft nur das einzelne Kind und ist in der Konsole sichtbar. Die öffentliche Abfrage drosselt weiterhin nach vielen unbekannten Auftragskennungen.

## HTTP-Vertrag und Fehlercodes

Die [Schemas](../../packages/common/src/validators/assignment.ts) und [JSON-Beispiele](../../packages/common/src/contracts/assignment-examples.json) sind der gemeinsame Vertrag. Die Beispiele dokumentieren die Erfolgsformen und je Route alle Fehler mit Status und Körper. Zeiten im Auftrags-API sind ganzzahlige UTC-Epochenmillisekunden. Erforderliche nullable Felder erscheinen auch bei null. Auftragskennungen bestehen aus 32 Hex-Zeichen. Die PIN ist eine Zeichenfolge aus vier Symbolen des bestehenden PIN-Sets. Im `Review` verwendet `answer` die Eingabefelder `answerId`, `answerIds` oder `answerText` mit den gespeicherten Werten, bei Reihenfolge-Fragen also mit den IDs aus der festgehaltenen Fassung.

Die Auftragsrouten liefern JSON-Fehler als `{"error":"code"}`. Nur `locked` ergänzt `retryAfterSeconds`. Ein Erfolg mit Status 204 hat keinen Körper. Geschützte Kinderrouten nutzen `Authorization: Bearer <token>`. Die Konsole nutzt Bearer oder `X-Manager-Token`. Die Namensliste beschränkt sich auf `studentId` und `displayName` aktiver Mitglieder. GET, Login und Stand antworten mit `Cache-Control: no-store`.

| Methode und Pfad | Anmeldung | Anfrage | Erfolg | Fehler |
|---|---|---|---|---|
| GET `/api/assignment/:id` | frei | — | 200 `AssignmentPublic` mit `version: 2` | 404 `not_found`, 429 `rate_limited`, 500 `internal` |
| POST `/api/assignment/:id/login` | frei | `{studentId, pin}` und `X-Assignment-State: 2` | 200 `AssignmentStudentSession` mit `showSolutions: boolean` gemäss Einstellung der Lehrperson und `partialCount` je Ergebnis | 400 `invalid_request`, 403 `invalid`, 404 `not_found`, 429 `locked`, 500 `internal` |
| GET `/api/assignment/:id/session` | Kind | `X-Assignment-State: 2` | 200 `AssignmentStudentState` mit `showSolutions: boolean` und `partialCount` je Ergebnis. Derselbe Stand wie bei der Anmeldung, ohne Token und Ablauf. Liest nur, verlängert den Zugang nicht und gibt nie einen Versuch ab | 401 `login_required`, 500 `internal` |
| POST `/api/assignment/:id/attempt` | Kind | `{}` | 200 `AssignmentAttemptState` | 401 `login_required`, 409 `closed`, 409 `attempt_limit`, 500 `internal` |
| POST `/api/assignment/:id/answer` | Kind | `AssignmentAnswerRequest` | 200 `AssignmentAnswerResponse` | 400 `invalid_request`, 401 `login_required`, 404 `attempt_not_found`, 409 `attempt_submitted`, 409 `assignment_closed`, 500 `internal` |
| POST `/api/assignment/:id/submit` | Kind | `{attemptId}` und `X-Assignment-State: 2` | 200 `AssignmentSubmitResponse` mit `partialCount` im Ergebnis | 400 `invalid_request`, 401 `login_required`, 404 `not_found`, 409 `assignment_closed`, 409 `attempt_empty`, 500 `internal` |
| POST `/api/assignment/:id/logout` | Kind, optional | `{}` | 204 | — |
| POST `/api/assignment` | Konsole | `AssignmentCreateRequest` | 200 `AssignmentSummary` | 400 `invalid_request`, `deadline_in_past`, `attempts_out_of_range`. 404 `not_found`, `quiz_not_found`, `class_not_found`. 409 `class_inactive`, `class_empty`, `id_conflict` |
| GET `/api/assignment` | Konsole | optionaler Query-Filter `quizzId` | 200 `{assignments: AssignmentSummary[]}` | — |
| GET `/api/assignment/:id/results` | Konsole | `X-Assignment-State: 2` | 200 `AssignmentReport` mit `partialCount` je Versuch | 404 `not_found` |
| PATCH `/api/assignment/:id` | Konsole | `AssignmentPatchRequest` | 200 `AssignmentSummary` | 400 `invalid_request`, `deadline_in_past`, `attempts_out_of_range`. 404 `not_found` |
| DELETE `/api/assignment/:id` | Konsole | — | 204 | 404 `not_found` |
| POST `/api/assignment/:id/unlock` | Konsole | `{studentId}` | 204 | 404 `not_found` |

Alle Konsolenrouten liefern zusätzlich 401 `unauthorized` und 500 `internal`. Die Rolle `user` erhält dieselbe 401 wie eine Anfrage ohne Anmeldung. Der Rückgabegrund `blockedReason` für die Kinderseite verwendet weiterhin `closed` oder `attempt_limit`.

Bei Stufe 2 zählt `partialCount` alle gewerteten Antworten mit `correct: false` und `points > 0`. Das Feld ist auch bei null Treffern Pflicht. Ohne `X-Assignment-State: 2` erhalten zwischengespeicherte Clients die bisherige Antwortform. `partialCount` fehlt auf allen vier Routen und `showSolutions` fehlt bei Login und Stand.

Die Kinderseite zeigt bei offenen Aufträgen mit eingeschalteten Lösungen, wann diese verfügbar werden. Beim Wechsel in den Vordergrund aktualisiert sie Übersicht und Ergebnis still, solange kein Versuch offen ist. Bei 401 erscheint erneut die Anmeldung.

Die fünf Solo-Routen behalten ihre vorhandenen Anfrage-, Erfolgs- und Klartextfehlerformen. Die Tabelle benennt ihre Fehler. Die Kennungen der bestehenden Klartextfehler in den Beispielen sind Prüfnamen für die dort angegebenen Körper.

| Pfad unter `/api/quizz/:id` | Methode | Erfolg 200 | Klartextfehler |
|---|---|---|---|
| `/solo` | GET | Titel, lösungsfreie Fragen, `studyAllowed` | 400 ungültige Quiz-ID, 403 `assignment_open`, 404 Quiz fehlt, 429 Drossel |
| `/check-answer` | POST | Urteil, Zusatzfelder und Lösungen nach Freigabe | 400 ungültige Quiz-ID, Frage, Antwortindex oder JSON. 403 `assignment_open`, 404 Quiz fehlt, 413 Körper zu gross, 415 Content-Type, 422 JSON-Felder, 429 Drossel |
| `/solo-score` | POST | Rangliste und optional `studyAllowed` | 400 ungültige Quiz-ID, JSON, Name oder Antworten sowie `assignment_not_supported`. 403 `assignment_open`, 404 Quiz fehlt, 409 Abgabekennung belegt, 413 Körper zu gross, 415 Content-Type, 422 JSON-Felder, 429 Drossel, 500 Datenbank, Speicherung oder Rangliste |
| `/practice-score` | POST | Leere Rangliste, `mode: "practice"` | 400 ungültige Quiz-ID oder JSON, 403 `assignment_open`, 413 Körper zu gross, 415 Content-Type, 429 Drossel |
| `/study` | GET | Titel, Fragen mit Lösungen, `mode: "study"` | 400 ungültige Quiz-ID, 403 `assignment_open`, `study_denied` oder `game_live`, 404 Quiz fehlt, 429 Drossel, 500 Aufbau der Antwort fehlgeschlagen |

`solo-score` lehnt das frühere Feld `assignmentId` mit 400 `assignment_not_supported` ab, auch in zwischengespeicherten Clients. `studentToken`, alte Auftragsranglisten und der Auftragsweg über `solo_sessions` entfallen. Übernommene freie Solo-Abgaben behalten ihre Abgabekennung und können weiter wiederholt werden. Die bisherigen Validator-Exporte bleiben bis S3/W1 erhalten. Beim Laden der Auftragsseite übernimmt der Service Worker die aktuelle App-Version sofort, solange kein Versuch offen ist. Release-Abnahme mit einem geöffneten 8.2-Tab ist Pflicht.

## Freigabematrix

Die zentrale Abfrage `quiz_locked_by_assignment` prüft je Quiz, ob mindestens ein Auftrag keine Frist hat oder seine Frist noch bevorsteht. Auch ein Auftrag mit deaktivierter oder gelöschter Klasse zählt bis zur Frist, zum Schliessen oder zum Löschen. Eine Verlängerung sperrt das Quiz erneut. Die Antwortprüfung ausserhalb der Auftragsrouten behält eine Datenbankabfrage je Anfrage für die Lösungsfreigabe.

| Weg | Kein offener Auftrag zum Quiz | Mindestens ein offener Auftrag, Eigentümer oder Admin | Mindestens ein offener Auftrag, alle anderen |
|---|---|---|---|
| Freies Solo und Üben, Fragen laden | Bestand | Bestand | 403 `assignment_open` |
| `check-answer` im freien Solo oder Üben | Urteil und Lösungen nach bestehender Sichtbarkeits- und Spielregel | Bestand | 403 `assignment_open` |
| `solo-score` und `practice-score` | Bestand | Bestand | 403 `assignment_open` |
| Lernmodus | Nach bestehender Sichtbarkeits- und Spielregel | Erlaubt | 403 `assignment_open` |
| Editorvorschau | Eigentümer wie im Bestand | Eigentümer wie im Bestand | Nicht erreichbar |
| Auftragsversuch | Kein neuer Versuch nach Frist. Gespeicherte Urteile und Ergebnisse bleiben abrufbar | Managerrolle ändert den Kinderzugang nicht | Mit gültigem Kinderzugang Urteil, keine Lösung |
| Auftragslösungen | Gültiger Kinderzugang, eigenes bestes Ergebnis und `showSolutions: true` | Gesperrt | Gesperrt |
| Live-Spiel | Bestand | Bestand | Bestand. Die Lehrperson bestimmt die Anzeige |

Antwortet die Datenbank nicht rechtzeitig, liefern die fünf Solo-Wege 503 `unavailable`. Das gibt nichts frei und gilt nicht als Sperre, der Browser bietet das erneute Senden an. Bei mehreren Aufträgen werden Lösungen erst frei, wenn alle geschlossen sind. Im Auftragsquiz enthält die Frage nur Spieldaten. Das Urteil ist bei teilbewerteten Antworten separat von den Punkten abrufbar. Die Lösungsansicht enthält die festgehaltenen Fragen, die Lösung und die eigenen Antworten des besten Versuchs.

## Konsole und Kinderseite

- Im Tab «Spielen» ergänzt «Als Auftrag austeilen» die kompakte Fussleiste vor «Spieloptionen». Die Aktion erscheint mit eingeschalteter Klassenverwaltung und ist ohne Quiz gesperrt. Der Dialog verlangt eine Klasse, nennt fehlende Klassen oder Kinder am Feld und warnt mit Namen bei gleichen Anzeigenamen. Der Dialog nennt unbewertete Fragen und erlaubt ein Quiz ohne bewertete Frage. Vorgaben sind ein Versuch, Lösungsfreigabe nach Frist und bei «Bis» lokal 18:00 in sieben Kalendertagen. Eine abgelaufene oder nicht existierende Ortszeit ist ungültig. Bei der doppelten Stunde gilt das erste Vorkommen. Datum, Uhrzeit und Wochentag folgen der Zeitzone des Geräts.
- Der Austeil-Dialog zeigt den vollen Link `/quizz/<quizId>/assignment/<assignmentId>`, QR-Code, Kopieren und Drucken. Die Druckansicht enthält Titel, Klasse, Frist, QR-Code und Link. Namen und PINs sind im Ausdruck ausgeschlossen. Der Dialog erklärt, dass jede Person mit dem Link die Namen sehen kann.
- «Ergebnisse» bietet immer «Spiele | Aufträge». Die Liste zeigt Quiz, Klasse, Frist, Status, Abgabezahl und Aktionen für Austeilen, Ändern, Schliessen und Löschen. Die Detailansicht zeigt die aktiven Kinder sowie frühere Mitglieder mit Versuch, Kinder ohne Abgabe zuerst. Der Bericht zeigt Zustand, Versuche und bestes Ergebnis. Er zeigt je Frage die richtigen Antworten oder bei unbewerteten Fragen die Zahl beantworteter Fragen. Beide Zahlen beziehen sich auf den besten Versuch je Kind. Die Detailansicht liefert alle abgeschlossenen Versuche mit Abgabezeit und Verdict je Frage. «Teilweise» bedeutet falsch mit Punkten über null. Ein richtiges Urteil mit weniger als 1000 Punkten bleibt richtig. Ein Ergebnis ohne Punktmaximum erscheint als «Abgegeben».
- Die Lehrperson lädt den Bericht bei Bedarf erneut. Ändern bündelt Frist, Versuchslimit und Lösungsfreigabe. Vor dem Wiederöffnen warnt der Dialog vor möglicherweise bereits gesehenen Lösungen. Schliessen und Löschen verlangen Bestätigung. Beim Löschen nennt die Rückfrage die Zahl der Versuche. Der Bericht zeigt die PIN-Sperre und bietet «Entsperren». Die PIN selbst bleibt im Tab «Schüler».
- CSV entsteht im Browser mit UTF-8-BOM, CRLF und Komma. Spalten sind `Klasse, Name, Zustand, Versuche, Punkte, Maximum, Prozent, Abgegeben am, F1 … Fn`. Je Kind wird der beste Versuch exportiert. Frühere Mitglieder und Kinder einer gelöschten Klasse erscheinen im Export nur mit Abgabe. Zellen unbewerteter Fragen bleiben leer. Der Dateiname folgt `auftrag-<quiz>-<klasse>-<JJJJ-MM-TT>.csv`. Der bestehende CSV-Feldschutz entschärft führendes `=`, `+`, `-`, `@`, Tabulator und Wagenrücklauf und quotet Kommas, Anführungszeichen und Zeilenumbrüche.
- Kinder wählen ihren vollständig erfassten Namen aus der alphabetischen, durchsuchbaren Liste und geben ihre Emoji-PIN ein. «Mein Name fehlt» und «PIN vergessen?» verweisen auf die Lehrperson. Die Übersicht zeigt Name, Frist, Versuche und bisherige Ergebnisse. Hauptaktion ist Starten, Weitermachen, Nochmals versuchen oder keine. Der Stand bleibt serverseitig und lässt sich nach einer neuen Anmeldung wieder aufnehmen.
- Beim Lösen zeigt die Kopfzeile Name und Abmelden, ab zehn Minuten vor Frist zusätzlich die lokale Abgabezeit. Antworten zählen in der Oberfläche erst nach Serverbestätigung. Bei Verbindungsfehler bleibt die Frage stehen und kann erneut gesendet werden. W1 behandelt 4xx/5xx getrennt vom Urteil und aktualisiert die Übersicht bei `attempt_submitted`. Bei abgelaufenem Zugang führt eine neue Anmeldung zum gespeicherten Stand. Ein Fehler bei der Abgabe lässt die Wiederholung mit derselben Versuchs-ID zu.
- Das Ergebnis zeigt «Abgegeben», richtig/gesamt, Prozent bei vorhandenem Punktmaximum und verbleibende Versuche. Lösungen verwenden je Frage die eigene Antwort und das gespeicherte Urteil. «Abmelden» und «Fertig» rufen Logout und leeren den Store. Im Auftragsmodus bleiben Token, Name und Antworten nur im Arbeitsspeicher. Alle drei Solo-Speicherpfade bleiben für diesen Modus ausgeschaltet. Nach einem Neuladen beginnt die Seite mit Anmeldung. Aufträge zeigen keine Rangliste, Belohnungen oder Antworten anderer Kinder.
- UI-Texte stehen in `assignments.*` in `manager.json`, `game.json` und `errors.json` für de, en, es, fr, it und zh. W4 zeigt die neuen Texte an den bestehenden Solo-, Üben-, Lern- und Quizlöschwegen. Oberflächen folgen [design.md](../../design.md). Die Kinderseite unterstützt 320 px Breite, Tastatur und Screenreader, Textfelder ab 16 px und Tippflächen ab 44 px. Die Abnahme erfolgt auf Chrome 100 sowie iOS 16.0.

## Datenschutz und Ausrollen

Die Namensliste liefert nur aktive Mitglieder und keine PINs. Der Bericht und der Export enthalten keine PINs oder Kinderantworttexte. Der CSV-Export enthält keine IDs. In Logs stehen weder Namen noch PINs noch Zugangstoken. In den Auftragstabellen stehen keine IP-Adressen. Ein gültiger Token gewährt nur Zugang zu den eigenen Antworten.

Vor dem Ausrollen wird die Datenbank gesichert. `solo_sessions`, `solo_results.assignment_id` und `assignments.assigned_to` bleiben für den Rückweg vorhanden. Version 8.2 meldet nach Migration 030 erst nach dem Rückweg wieder bereit. Bei Rückfall Release 9 stoppen, bei Bedarf CSV exportieren, dann `db/rollback/030_down.sql` ausführen. In einer Transaktion werden die beiden neuen Tabellen gelöscht, alle Aufträge entfernt, die neuen Spalten zurückgebaut, der Quiz-Fremdschlüssel auf `ON DELETE CASCADE` zurückgesetzt und Migration 030 aus `_sqlx_migrations` entfernt. Danach 8.2 starten und `/readyz` mit Status 200 sowie ein Live-Spiel prüfen.

## Pakete und Abnahme

V0 friert Vertrag, Texte und Fristrechnung ein. S1 setzt Migration, Sperren und Persistenz um. S2 setzt die HTTP-Routen samt Eigentümerschutz um. S3 baut nach S2 die alten Auftragswege aus den Solo-Routen zurück. S4 meldet den benannten Fremdschlüssel beim Quiz-Löschen nach S1.

W1 bis W4 beginnen nach Release 8.4. W1 baut die Kinderseite und behandelt Fehler im gemeinsamen Solo-Store. W2 baut Erstellen und Austeilen. W3 folgt nach W2 und baut Liste, Detail, Änderungen und Export. W4 bindet die Bestandsmeldungen ein und prüft den Übergang bei bereits offenem Solo oder Üben. Browserabnahmen benötigen die zugehörigen Serverrouten.

S1/S2 prüfen echte Postgres-Transaktionen, Fristgrenzen, Entzüge, den PIN-Zähler und Wiederholungen sowie die gemeinsamen Vertragsbeispiele. S3 prüft die Freigabematrix einschliesslich mehrerer Aufträge und Wiederöffnen. E1 prüft den durchgehenden Ablauf mit getrennten Kindern, Neustart, Auswertung, CSV und Löschen. R1 probt den Rückweg mit dem echten 8.2-Abbild, prüft einen offenen 8.2-Tab und nimmt beide Zielgeräte ab.
