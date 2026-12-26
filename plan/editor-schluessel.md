# Übersetzungsschlüssel für ED1 bis ED4

Die Schlüssel stehen in `de`, `en`, `es`, `fr`, `it` und `zh` bereit. Bei Schlüsseln mit `_one` und `_other` den Basisnamen mit `{ count }` aufrufen. `numbers` enthält die sichtbaren Fragenummern. `label` ist die sichtbare Antwortkennung.

| Schlüssel | Deutsch | Paket |
|---|---|---|
| `quizz:editor.incompleteQuestions_one` | {{count}} Frage ist unvollständig: {{numbers}} | ed1 |
| `quizz:editor.incompleteQuestions_other` | {{count}} Fragen sind unvollständig: {{numbers}} | ed1 |
| `quizz:editor.questionDeleted` | Frage gelöscht | ed1 |
| `quizz:editor.undo` | Rückgängig | ed1, ed2 |
| `quizz:editor.keepOneQuestion` | Mindestens eine Frage muss bleiben | ed1 |
| `quizz:editor.answerRemoved` | Antwort entfernt | ed2 |
| `quizz:editor.emptyMarkedAnswer` | Die als richtig markierte Antwort {{label}} ist leer. | ed2 |
| `quizz:noAnswers.slider` | Keine Antworten nötig. Lege die richtige Zahl fest. | ed2 |
| `quizz:noAnswers.dropPin` | Keine Antworten nötig. Markiere die richtige Stelle im Bild. | ed2 |
| `quizz:noAnswers.mathematik` | Keine Antworten nötig. Gib die Lösung als Zahl ein. | ed2 |
| `quizz:noAnswers.confidence` | Keine Antworten nötig. Die Spieler geben an, wie sicher sie sich sind. | ed2 |
| `quizz:noAnswers.wordCloud` | Keine Antworten nötig. Die Spieler geben eigene Begriffe ein. | ed2 |
| `quizz:noAnswers.brainstorm` | Keine Antworten nötig. Die Spieler bringen eigene Ideen ein. | ed2 |
| `quizz:noAnswers.microLesson` | Keine Antworten nötig. Die Spieler lesen den Merktext. | ed2 |
| `quizz:question.media.youtubeUnsupported` | YouTube-Links lassen sich hier nicht abspielen. Füge die direkte Adresse einer Videodatei ein. | ed2 |
| `quizz:type.classModeHint` | Weitere Fragetypen gibt es im Klassenmodus. | ed3 |
| `manager:ai.generate.freeSlots_one` | {{count}} freier Platz | ed3 |
| `manager:ai.generate.freeSlots_other` | {{count}} freie Plätze | ed3 |
| `manager:quizz.csv.sampleFile` | Beispieldatei | ed4 |
| `manager:quizz.importPreviewTitle` | Importvorschau | ed4 |
| `manager:quizz.sortLastEdited` | Zuletzt bearbeitet | ed4 |
| `manager:templates.quizTitle` | Titel des Quiz | ed4 |
| `quizz:question.media.linkInsert` | Link einfügen | ed2 |
| `quizz:question.media.generateImage` | Bild mit KI erzeugen | ed2 |
| `quizz:question.media.replaceImage` | Bild ersetzen | ed2 |
| `quizz:question.media.removeImage` | Bild entfernen | ed2 |
| `quizz:examples.optional` | Beispiele (freiwillig) | ed2 |
| `quizz:slider.title` | Zahl und Lösung | ed3 |
| `quizz:question.config.scoring` | Punkte | ed3 |
| `quizz:question.config.pointsNormal` | Normal | ed3 |
| `quizz:question.config.pointsDouble` | Doppelt | ed3 |
| `quizz:question.config.pointsNone` | Keine (Übung) | ed3 |
| `quizz:question.config.pointsHint` | Doppelte Punkte gelten im Live-Spiel. | ed3 |
| `manager:ai.generate.configure` | KI einrichten | ed3 |
| `manager:ai.generate.notConfigured` | Für Fragen ist noch keine KI eingerichtet. | ed3 |

ED3 kann für die Typerklärungen die bestehenden `quizz:type.*Desc`-Schlüssel verwenden. ED4 kann für das Dateiformat CSV weiterhin `manager:quizz.csv.title` verwenden. `manager:quizz.importPreviewTitle` ist die gemeinsame Überschrift für CSV und JSON.
