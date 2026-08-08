# maya-climber — Herkunft (WP mayafig-2)

Generiert 2026-08-08 via Grok Imagine (grok.com-Subscription, Orchestrator-
Media-Lane) — KEINE Fremdlizenz, generiertes Werk. Drei Posen (idle, climb,
celebrate), designt FÜR 44px Anzeigehöhe (Ablage 88px = 2×DPR).

Stil-Vorgabe: flat cartoon, dicke dunkle Konturen, keine Gradients; Körper
neutral hellgrau (~#D0D0D0) als Team-Tint-Basis; Festfarben nur an
Kopfschmuck (Quetzal-Grün/Gold), Ohrschmuck, Lendenschurz.

Verarbeitung: Weiss-Keying (>238/Kanal → Alpha 0), Bounding-Crop, LANCZOS
auf 88px Höhe. Rohbilder: /nvmetank1/AI/grok-imagine/output/grok-mayafig2-*.jpg

44px-Abnahme-Test (goals-5 §mayafig-2): BESTANDEN — Beweis:
docs/screenshots/mayafig2-44px-test.png. Einbau: WP mayafig-3 (optionale
Texturen, Vektor bleibt Fallback; Team-Tint nur auf den Grau-Körper).

## Nachtrag 2026-08-08 (Tint-Klotz-Befund)

sprite.tint auf den Grau-Master multipliziert auch Konturen/Festfarben →
dunkler Klumpen (pyrpol-2-Fehler, per Crop belegt:
docs/screenshots/mayafig3-tint-REJECT.png). Deshalb liegen jetzt 12
VORGEFÄRBTE Varianten daneben (maya-climber-<pose>-<team>.png, Teams
red/blue/green/yellow aus index.css --team-*): Grau-Band-Pixel (Sättigung
<0.16, Helligkeit >90) per Luminanz auf die Teamfarbe moduliert, Festfarben
unangetastet. Der Renderer wählt die Team-Textur und setzt KEIN tint
(0xFFFFFF). Beweis: docs/screenshots/maya-teams-44px.png.
