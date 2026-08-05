# [Owner-Attachment 2026-08-05] ChatGPT-Entwurf: Interaktive Tiefseeschlucht

> Vom Owner im Chat geliefert („idee von chatgpt die du integrieren kannst,
> oder crossreviewen"). Cross-Review + verbindliche Einordnung:
> docs/design/tiefsee-start-prompt.md — Kernmodell (Pro-Spieler-Fischrennen)
> steht im Widerspruch zu den Owner-Entscheiden Team-Korallenriff +
> 1:1-FLB-Mapping; Guardrails wurden übernommen, Repo-Abweichungen sind dort
> in §5 korrigiert. NICHT direkt als Auftrag ausführen.

## Ziel

Implementiere die **Tiefseeschlucht** als vollständig integrierten, interaktiven Razzoozle-Spielmodus.

Die Tiefseeschlucht ist **kein statischer Hintergrund und kein separates Minigame**. Sie muss mit dem laufenden Quiz, dem Echtzeit-Multiplayer, den Antworten, Punkten, Streaks, Runden, Reconnects und Rangänderungen interagieren – **nach demselben technischen und funktionalen Muster wie der bereits vorhandene Spielmodus „Blüten Battle"**.

Vektor-Sets als visuelle Grundlage:
- Hai-/Raubfische: https://www.vecteezy.com/vector-art/18977601-set-of-shark-fish-cartoon-vector-illustration-on-white-background
- Orange Cartoon-Fische: https://www.vecteezy.com/vector-art/224207-cartoon-fish

## Nicht verhandelbare Grundregel: „Blüten Battle" ist die Source of Truth

Zuerst die vollständige FLB-Implementierung finden (Game-Mode-Registrierung, Manager-Konfiguration, Presenter/Display, Player-Client, Host-Steuerung, Socket-Events, Rust-Backend, gemeinsame TS/Rust-Typen, Scoring/Fortschritt, Runden-/Question-State, Reconnect/Rehydration, Team/Solo, Tests, Assets, Audio, Reduced Motion, Responsive). Tatsächlich gefundene Namen/Dateien/Typen/Events verwenden; kein Parallelsystem erfinden.

Architekturregel: dieselbe Game-Mode-Infrastruktur, dieselben autoritativen Zustände, bestehende Events wiederverwenden, Scoring nicht duplizieren, Regeln nicht clientseitig neu berechnen, nur neue visuelle/thematische Interpretation, im Manager wie FLB auswählbar. Falls eine generische Battle-/Progress-Engine existiert: sauber extrahieren/erweitern statt kopieren+umbenennen.

## Spielidee

Jeder Spieler = oranger Cartoon-Fisch in einer Unterwasserschlucht. Quizleistung steuert Bewegung: richtige Antworten treiben tiefer/weiter; schnelle richtige Antworten = stärkerer Schub; Streaks = leuchtender Combo-Zustand; falsche Antworten = kurze humorvolle Rückschlaganimation; ausgelassene/zu späte Antworten = Drift; Rangänderungen = sichtbares Überholen; Raubfische/Hindernisse visualisieren Gefahren; finale Reihenfolge ausschließlich aus dem autoritativen Razzoozle-Ergebnis. Keine eigene Punktewährung oder Siegbedingung.

## Verbindliche Übertragung von „Blüten Battle" (Mapping-Tabelle)

| Blüten-Battle-Konzept | Tiefseeschlucht-Entsprechung |
|---|---|
| Pflanze bzw. Spielerobjekt | persönlicher orangefarbener Fisch |
| Beet/Bahn/Spielerposition | Tiefenbahn bzw. Schwimmbereich |
| Wachstum/Fortschrittsstufe | Strecke und erreichte Tiefe |
| Wachstumsanimation | Schwimmschub mit Blasenspur |
| richtige Antwort | Fisch schwimmt sichtbar vorwärts/tiefer |
| Geschwindigkeitsbonus | Stärke/Länge des Schwimmschubs |
| Streak | biolumineszentes Leuchten + Combo-Blasen |
| falsche Antwort | Fisch erschrickt, kurz gebremst/Strömung |
| keine Antwort | Drift ohne Fortschritt |
| Positionswechsel | Überholanimation mit Tiefenwechsel |
| Battle-Gefahr/Angriff | Hai, Raubfisch, Strömung, Felsenge |
| Schutz-/Bonuszustand | Blasenhülle oder Lichtaura |
| Rundenabschluss | Sammelbewegung zum nächsten Abschnitt |
| Endzustand | Zielkammer/Tiefseeportal/finale Lichtung |
| Gewinnerdarstellung | Siegerfisch vorn, übrige nach Rang |

Semantik muss FLB entsprechen (keine erfundenen Strafen — rein visuelle Rückschläge, wenn FLB keine Punkte abzieht).

## Quiz- und Szenenablauf

1. **Lobby**: Fisch pro Spieler (Name/Avatar wie FLB), Join-Animation, Leave per bestehender Logik, Reconnect ohne Doppel-Fisch, PIN/QR/Host-Steuerung kompatibel.
2. **Spielstart**: Schlucht öffnet sich, gemeinsame Startposition, Countdown/Audio/Host aus dem Bestand, kein Verzögern des Quizstarts.
3. **Frage aktiv**: Antwortflächen unverändert bedienbar; Szene nur subtil bewegt; „Antwort eingereicht" neutral; VOR der Auflösung nirgends Korrektheit sichtbar; Answers-received-Counter korrekt.
4. **Antwortauflösung** (erst nach autoritativem Reveal): richtig → Vorwärtsschub (Zeitbonus = Intensität), fröhliche/entschlossene Mimik, Streak-Aura; falsch → erschrecken/kurz bremsen, KEINE erfundene Strafe, kurz, blockiert nicht; keine/späte Antwort → leichtes Zurückdriften, nur was die Logik tatsächlich bewirkt.
5. **Rang-/Fortschrittsphase**: Position aus autoritativem Rang/Fortschritt; sichtbares Überholen ohne Chaos; HUD (Punkte/Rang/Streak) bleibt klar lesbar; Endzustand exakt Server-State.
6. **Nächste Frage**: neuer Schluchtabschnitt, kontrollierte Kamera, keine Neumontage, Identität/Position/Streak stabil, nichts verdeckt Frage/Timer/Antworten.
7. **Spielende**: Reihenfolge ausschließlich aus dem Endergebnis; Siegerfisch erreicht Ziel zuerst; Podium/Awards/Achievements bleiben; Tie-Break wie im Bestand.

## Presenter/Player/Host

- **Presenter**: Schluchtabschnitt, alle Fische, Namen, Reihenfolge, Frage+Auflösung, Timer, Counter, Punkte/Rang — keine überdeckten HUD-Bereiche. Bei vielen Spielern: Gruppierung/gestaffelte Bahnen, Führende priorisieren, kein Y-Stapeln, FLB-Skalierungsstrategie wiederverwenden, ab hoher Zahl reduzierte Darstellung.
- **Player-Client**: eigener Fisch, Zustand, Tiefe/Fortschritt, Punkte, Rang, Streak, kurze Reveal-Reaktionen. Antwort-Controls haben Vorrang. KEIN Geschicklichkeitsspiel/Tipp-Steuerung.
- **Host**: bestehende Buttons/Abläufe unverändert; manuelles+automatisches Fortschalten; Pause/Reconnect/Resume/Abbruch wie FLB; keine Sonderlogik in generischen Host-Komponenten.

## Multiplayer und autoritativer Zustand

Server bestimmt: Frage, Question-State, Antworten, Korrektheit, Antwortzeit, Punkte, Streak, Rang, Team, Rundenfortschritt, Spielende. Client interpoliert nur. **Determinismus**: gleicher Server-State → gleicher logischer Zielzustand auf allen Clients; erlaubt: dekorative Partikel/Ambient; verboten: abweichende Reihenfolge/Fortschritt, clientseitige Zufalls-Gefahren mit Gameplay-Effekt, lokale Punkteberechnung, nicht rekonstruierbare Zustände. **Reconnect/Late Join**: vollständige Wiederherstellung, Animationen abkürzbar, kein Doppel-Objekt, kein Fortschrittsverlust nach Refresh, alle Ansichten wieder synchron.

## Team-/Solo-/Klassenmodus

Team: Teamfarben erkennbar (Flossenband/Schild/Aura/Blasenspur), keine Voll-Umfärbung der Asset-Identität, Team-/Einzelrang wie Bestand. Solo: ein Fisch, Fortschritt aus Solo-Score, keine simulierten Gegner (außer Bestand hat Ghost/Replay). Klassen/Assignment: nur wenn der Bestand es dort unterstützt.

## Visuelle Gestaltung

Moderne 2D-Cartoon-Szene, kräftige Konturen, große lesbare Figuren, dunkle Tiefsee mit klaren Akzenten, nicht fotorealistisch, kompatibel mit dem Razzoozle-Client, HUD im Designsystem. **Tiefenebenen** (Parallax, nichts verdeckt HUD): ferner Verlauf+Lichtstrahlen → hintere Felswände → biolumineszente Pflanzen/Korallen → Spieler-/Gegner-Ebene → dezenter Vordergrund. **Farbwelt**: oben Petrol/dunkles Türkis, Mitte Tiefblau/Indigo, unten Navy→fast Schwarz; Akzente Cyan/Violett/Biolumineszenz-Grün; Spielerfische Orange/Gelb; Gegner Blau/kaltes Cyan; Teams über vorhandene Teamfarben als Sekundär-Marker. Bestehende Design-Tokens; neue Farben als semantische Tokens.

## Vektor-Assets

Orange Fische: Emotionen als Game-State-Sprites (Idle neutral; abgegeben konzentriert/skeptisch; richtig fröhlich; Bonus entschlossen/wütend; falsch überrascht/traurig; keine Antwort erschöpft; Streak fröhlich+Leuchten; Niederlage traurig nicht demütigend; Sieg triumphierend). Blaue Raubfische: Silhouetten als Gefahren (schneller Jäger / normal / schwer / Boss-Hai) — inszenieren Quizreaktionen, verursachen KEINEN eigenen Zufalls-Schaden. Asset-Regeln: keine Hotlinks, kein Scraping, nur lokal+lizenziert, vorhandene Pipeline+Credits, Platzhalter+Mapping-Doku falls fehlend, SVGs optimieren ohne Mimik/Konturen zu beschädigen. (Zielstruktur-Vorschlag public/assets/gamemodes/deep-sea-trench/… — an reale Konventionen anpassen.)

## Animationen

Spielerfisch: Idle-Schweben, Richtungs-Schwimmen, Squash-and-Stretch beim Boost, Blasenspur nach Bonusstärke, Neigung beim Auf/Absteigen, kontrolliertes Überholen, klarer Erschreck-Zustand, weiche Rückkehr. Umgebung: aufsteigende Blasen, dezente Partikel, pulsierende Biolumineszenz, langsame Pflanzen, kontrolliertes Parallax, Schatten ferner Tiere. Performance: vorhandenes Animationssystem, transform/opacity, keine Reflows/unkontrollierte Timer, Cleanup bei Unmount, Pause bei unsichtbarer Szene, reduzierte Partikel auf schwachen Geräten, prefers-reduced-motion vollständig, keine neue große Rendering-Dependency.

## Komponenten-/Engine-Struktur (Zielbild — aus FLB ableiten)

SharedBattleEngine (authoritative adapter / progress+rank projection / reconnect hydration / animation event queue / a11y prefs / game-mode renderer: BloomBattleRenderer + DeepSeaTrenchRenderer). UI: DeepSeaTrenchScene (Background, TrenchWalls, BioluminescentDecor, PlayerFishLayer, PredatorEventLayer, BubbleParticles, DeepSeaHud, ForegroundOcclusion). Fischkomponente erhält: stabile Player-ID, Name, Avatar, Team, Rang, Punkte, Streak, Antwortstatus, Korrektheit nach Reveal, Fortschritt, Zielposition, Animationsereignis, Reduced-Motion. Keine Game-Regeln im Renderer.

## Animation Event Queue

Prüfen, ob FLB Ereignisse (Wachstum/Treffer/Bonus/Rangwechsel) zwischenspeichert: falls ja erweitern; falls nein kleine generische Event-Projektionsschicht (autoritativer Endzustand > vollständiges Abspielen; bei Reconnect/Rückstand überspringen). Beispiel-Typen: answer-submitted, correct-boost{intensity}, wrong-current, timeout-drift, streak-glow{streak}, rank-overtake{from,to}, section-transition{questionIndex}, finish{standings}. Vorhandene Typen/Namen bevorzugen.

## HUD-Integration

Kein isoliertes HUD. Wiederverwenden: Frage/Fortschritt, Timer, Answers received, Score, Rang, Streak, Teamstatus, Identität, Host-Aktionen, Verbindungs-Status. Szene in der Content-Zone; Safe Zones definieren und testen.

## Manager-Integration

Auswählbar wo FLB auswählbar ist: eindeutige Mode-ID nach Konvention, Name „Tiefseeschlucht", lokalisierbare Beschreibung, Vorschau/Thumbnail, Capability-Metadaten, Feature-Flags nur falls Architektur sie verlangt, kompatible Quiztypen, Team/Solo gemäß tatsächlicher Unterstützung, Konfiguration nur über vorhandene Schemas. Keine hardcodierten deutschen Texte; alles in i18n.

## Audio/Haptik

Nur vorhandene Systeme. Zuordnung: Antwort abgegeben=kleine Blase; richtig=kurzer Wasser-Schub; Bonus=stärkerer Schub; falsch=gedämpfte Strömung; Streak=heller biolumineszenter Ton; Rangaufstieg=Sonar-Ton; Spielende=Tiefsee-Fanfare. Nutzerpräferenzen respektieren, kein Autoplay außerhalb des Bestands, keine übermäßige Haptik, Reduced Motion/Accessibility beachten.

## Responsive

Desktop/Beamer: mehrere Spieler, klare Staffelung, volle Parallax. Tablet: reduzierte Deko, größere Labels. Smartphone: Fokus eigener Fisch, Antwortflächen frei, minimale Partikel, keine unlesbaren Gegner, Zustände über Mimik/Bewegung/HUD. Viele Spieler: FLB-Strategie übernehmen; sonst stabile Bahnen/Cluster, Führende detailliert, Rest vereinfacht, stabile Positionen, DOM begrenzen.

## Accessibility

Deko aria-hidden; Statusänderungen über Live-Regionen; Gefahr nie nur über Farbe; Team zusätzlich über Symbol/Muster/Label; keine schnellen Blinkeffekte; Reduced Motion; Kontraste; Quiz vollständig per Tastatur/Screenreader.

## Tests

Unit/Component (mind.): Registrierung korrekt; gleiche Quiz-States → gleiche Fortschrittswerte wie gemeinsame Engine; kein Korrektheits-Leak vor Reveal; richtig→Boost; falsch→keine Punkteänderung außerhalb Scoring; keine Antwort→nur vorgesehene Reaktion; Streak nutzt autoritativen Streak; Rangänderung endet korrekt; Reconnect ohne Doppel-Fisch; Reduced Motion reduziert; Mobile reduziert Deko; Unmount räumt auf; Asset-Fallbacks; Übersetzungen vollständig. Rust/Socket: nur ergänzen wenn FLB Mode-spezifischen State braucht; Schema-Kompatibilität, Serde, Reconnect-Snapshot, Late Join, Host Resume, Teammodus, Spielende, keine Regression. E2E: kompletter Durchlauf (Host erstellt, 2+ Spieler, Start, unterschiedlich schnelle richtige/falsche Antworten, Reveal-Disziplin am Presenter, synchrone Rangänderung, Refresh-Restore, nächste Frage, Podium == autoritativ) + Mobile, Display, Reduced Motion, Team, 20+ simulierte Spieler, Lastfall ohne Animationskollaps.

## Akzeptanzkriterien

Im Manager wie FLB auswählbar; bestehender Quizablauf vollständig verwendet; stabiler synchronisierter Fisch pro Spieler; Reaktionen erst nach offizieller Auflösung; richtig/Zeitbonus/Streak/Rang visuell nachvollziehbar; keine eigene Scoring-/Sieglogik; Presenter/Player/Host derselbe autoritative Zustand; Reconnect+Refresh funktionieren; Team/Solo wie Bestand; Vektorfiguren sauber integriert; HUD/Antwortflächen nie verdeckt; Reduced Motion/Accessibility/Responsive ok; keine Hotlinks; Lizenz/Credits korrekt; keine unnötige große Dependency; Tests/Typecheck/Lint/Rust-Gates grün.

## Vorgehen (Phasen)

1. Repository-Audit (FLB-Dateien, Datenfluss Rust→Render, wiederverwendbare Bausteine, duplizierte Logik, geplante Dateien, Risiken). 2. Implementierungsplan (kleine WPs: Engine/Adapter extrahieren, Mode registrieren, Asset-Manifest, Renderer, Quiz-State-Reaktionen, Presenter, Player, Manager+i18n, Reconnect+Team/Solo, Tests+Visual Regression, Doku+Credits). 3. Umsetzung (vollständig, keine Mock-only-Lösung, keine zweite Scoring-Engine, keine neue Event-Familie ohne Not, kleine Commits, Tests je WP). 4. Verifikation (pnpm verify, bash rust/gate.sh, gezielte Tests, E2E/Visual Regression). 5. Abschlussbericht (Zusammenfassung, Mapping FLB→Tiefsee, geänderte Dateien, Mode-ID, Assets/Pfade, Lizenz, Datenfluss, Tests, Screenshots, Einschränkungen).
