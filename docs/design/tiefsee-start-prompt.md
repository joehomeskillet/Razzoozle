# Tiefsee — Start-Prompt für die neue Session (BINDEND)

Status: Übergabe-Dokument, 2026-08-05. Owner-Auftrag: „das nächste spiel
basierend auf blüten battle. maximale modularität und gemeinsame sachen
auslagern und je übernehmen." NOCH NICHTS UMSETZEN — dieses Dokument ist der
Startpunkt der nächsten Session.

## 1. Bereits entschiedene Fakten (Owner, 2026-08-05 — nicht neu verhandeln)

| Entscheid | Wert |
|---|---|
| Thema | **Tiefsee** |
| Team-Objekt (Pflanzen-Äquivalent, 10 Growth-Stufen) | **Korallenriff** — das FLB-Skelett-Rig (rig/plant-skeleton + plant-parts + SkeletonPlantView) wird als Korallen-Rig wiederverwendet |
| Ökonomie | **1:1-Mapping der FLB-Mechanik**: Lichtpunkte statt Sonnenpunkte; Wetter → Wasser (Strömung=Regen, Tintenwolke=acid_rain, Blasenschild=Schirm, Fischschwarm=Heuschrecken); Tiefsee-Seasons als Strömungs-Zyklen. Balancing-Zahlen bleiben gültig. |
| Reihenfolge | **Modularisierung ZUERST** (siehe §3), dann Tiefsee auf den extrahierten Kernen |

## 2. Offener Kern-Entscheid Nr. 1 für die neue Session (Owner fragen!)

Ein ChatGPT-Gegenentwurf (vollständig unter
`docs/attachments/2026-08-05/chatgpt-tiefseeschlucht-spec.md`) schlägt ein
**Pro-Spieler-Fischrennen** vor (jeder Spieler = oranger Fisch, Fortschritt =
Rang/Strecke, rein visuelle Quiz-Reaktionen, bewusst OHNE Battle-Ökonomie).
Das widerspricht in der Reinform der FLB-Basis-Direktive. Drei Modelle:

- **A — Team-Riff pur**: nur die Owner-Entscheide aus §1; Spieler wie in FLB
  nur übers Team sichtbar. Maximale Wiederverwendung, wenig Neu-Charme.
- **B — Fischrennen pur (ChatGPT)**: hoher Charme, per-Spieler-Sichtbarkeit;
  aber kaum Battle-Engine-Wiederverwendung → eher Leaderboard-Racer,
  verletzt „basierend auf Blüten Battle".
- **C — Hybrid (EMPFOHLEN, fremd-geprüft Groq: AGREE)**: Team-Korallenriff
  als Battle-Kern (volle Engine-Wiederverwendung) **plus** jeder Spieler als
  kleiner oranger Fisch beim eigenen Team-Riff, der NUR auf die eigene
  Antwort reagiert (Mimik-Sprites: abgegeben/richtig/falsch/Streak-Glow;
  keine zweite Ökonomie, keine eigene Punktelogik).
  **Benannte Risiken (früh testen, nicht rückblickend)**: (1) Beamer-Clutter
  ab ~12+ Spielern — Cluster-/Vereinfachungs-Strategie nötig; (2)
  Reveal-Animations-Performance — 20-Spieler-Prototyp-Test als frühes Gate.

## 3. Modularisierungs-Welle (VOR dem Tiefsee-Bau)

Grundlage: die zwei Referenz-Dokumente mit Modularitäts-Karten
(FLB-spezifisch vs. generisch, Aufwand S/M/L, Reihenfolge, harte Kopplungen
mit file:line):
- `docs/sdd/flower-battle-engine-reference.md` (Rust: Engine/Server/Protocol)
- `docs/sdd/experience-client-framework-reference.md` (Client: Szene/Atmosphere/Rig/Beweis-Harness)

Extraktions-Ziele (Vorschlag, per Karte verfeinern):
- Rust: `rust/engine/src/experience_core/` — Offer/Vote-Framework (inkl.
  Remove-on-Resolve-Lehre aus #1208!), Season-/Zyklus-Framework,
  Effekt-Choke-Muster (Schirm-Prinzip), Snapshot-Helpers (additiv +
  Safe-Default, v7/v9-Präzedenz), Determinismus-Utilities (Seed-Ableitung).
- Client: `packages/web/src/experiences/_core/` — Layer-Stack-Gerüst,
  Atmosphere-Controller-Basis (Pool+seeded+reducedMotion+Quality+Aggregator),
  Palette/Token-Resolver, Capture-/Beweis-Harness, Snapshot-Edge-Trigger.
- Beide Spiele (FLB + Tiefsee) übernehmen die ausgelagerten Teile („je
  übernehmen") — FLB wird auf die Kerne umgestellt, nicht nur kopiert.

## 4. Aus dem ChatGPT-Entwurf ÜBERNOMMENE Guardrails (gelten unabhängig vom Modell)

- Server bleibt autoritativ; Client interpoliert nur (FLB-Praxis).
- **Reveal-Disziplin**: vor der offiziellen Auflösung darf keine Ansicht
  Korrektheit verraten.
- Reconnect/Late-Join: kein Doppel-Objekt, logischer Zustand sofort korrekt,
  Animationen dürfen abgekürzt werden.
- Keine zweite Punktewährung/Sieglogik; Tie-Break identisch zum Bestand.
- HUD-Safe-Zones: bewegte Figuren verdecken nie Frage/Timer/Controls.
- Mimik-Sprite-Tabelle der Fische (idle/abgegeben/richtig/falsch/keine
  Antwort/Streak/Sieg/Niederlage) als Zustands-Mapping übernehmen.
- Visual-Event-Queue-Idee: erst prüfen, was FLB schon hat
  (Edge-Trigger-Muster in GardenScene/updateSnapshot), nicht neu erfinden.
- a11y: aria-hidden für Deko, Live-Regions, Gefahr nie nur über Farbe,
  reduced-motion vollständig (FLB-Muster: statisch-sichtbar).
- Asset-Regeln: keine Hotlinks, Lizenz-Doku in LICENSE-SOURCES.md
  (Vecteezy-Präzedenz: Pilz/Tufts/Zaun heute).

## 5. Bekannte KORREKTUREN am ChatGPT-Entwurf (Repo-Realität)

- Blüten Battle ist **team-basiert** (2–4 Team-Slots), nicht bahn-/
  spielerbasiert — „Bahn pro Spieler" existiert nicht als Vorlage.
- Struktur-/Pfadnamen im Entwurf (SharedBattleEngine,
  `public/assets/gamemodes/…`) existieren NICHT — reale Konventionen:
  `packages/web/src/experiences/<name>/` + Asset-Pipeline unter
  `packages/web/src/assets/experiences/…` (bakeSvgForPixi, targetRasterSize
  ×3-Heuristik, garden-scene-asset-urls-Muster).
- „pnpm verify" & Co: reale Gates sind tsc -b (packages/web), vitest,
  tokens:*-Kette, `bash rust/gate.sh` bzw. cargo test + clippy-stash-Vergleich.
- Rust-seitig existiert bereits ALLES für Ökonomie/State — es wird
  generalisiert (experience_core), nicht neu gebaut.

## 6. Assets (lizenziert bzw. zu lizenzieren)

- Vecteezy-API funktioniert (Key `/root/.vecteezy-key`, Account 171370,
  Download-Rezept + Konvertierung EPS→SVG via gs/pdftocairo: Memory
  `reference_vecteezy_api` + heutige Präzedenz Pilz 82087612/Tufts 74460057/
  Zaun 89281 in LICENSE-SOURCES.md).
- Vom Owner benannt, noch NICHT lizenziert (per API ziehen, IDs aus URLs):
  - Hai-Set: vecteezy.com/vector-art/18977601 (shark fish cartoon set)
  - Orange Cartoon-Fische: vecteezy.com/vector-art/224207 (cartoon fish)
  - Achtung: Ressourcen können API-unavailable sein (Präzedenz Pilz-Link
    51287681) → dann Alternativen suchen + Owner-Auswahl per Kontaktbogen.

## 7. Prozess-Regeln der neuen Session (heute erprobt)

- Workflows + Mikro-WPs + Code-Vorabklärung durch den Orchestrator
  (Memory `feedback_more_workflows_micro_wps`); Owner interaktiv fragen mit
  fremd-geprüften Empfehlungen; Beweisbild-Pflicht + Orchestrator-Nach-Crop;
  `claude-wp-verify` vor jedem Merge; git status als einziges
  Erfolgskriterium für Lane-Läufe; Worktree-Aufräumen NUR in agentenfreien
  Fenstern; `CI=true` ist kein install-guard-Override; pkill/killall verboten
  (nur eigene PID).
- Lanes (Owner-Direktive 2026-08-06, aktuellste Fassung): **vor allem grok,
  minimax und agy**; über orca die FREE-DeepSeek-Lanes
  `deepseek/deepseek-v4-flash-free` und `deepseek/deepseek-v4-pro-free`;
  dazu OpenRouter-Free-Pool + NIM. Weiter verfügbar: Kimi K3 über orca
  (nach Daemon-Neustart verlässlich), cursor/codex/spark; cline bis ~19.08. leer.

## 8. Erste Schritte der neuen Session (Reihenfolge)

1. Owner-Frage Modell A/B/C (§2, Empfehlung C mit Risiken) — dann Design-Doc
   nach Brainstorming-Skill fertigstellen (Spec → writing-plans).
2. Modularisierungs-Welle nach den beiden Referenz-Karten (§3) als
   Mikro-WP-Workflows; FLB auf die Kerne umstellen, Gates halten.
3. Tiefsee-Gerüst auf den Kernen (Palette/Szene/Riff-Rig-Skin), dann
   Ökonomie-Mapping, dann Fisch-Layer (falls C) mit frühem
   20-Spieler-Performance-Gate.
