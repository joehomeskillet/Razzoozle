# magictools TOP 25 für Razzoozle (Owner-Auftrag 2026-08-12)

Quelle: https://github.com/ellisonleao/magictools · Kuratiert vom Fable-Scout gegen den
realen Repo-Bedarf. **Bewertungsgrundlage:** Slot-basierte SFX-Pipeline existiert
(`packages/web/src/features/game/utils/sfx.ts`: SoundSlots, Theme-Override, gebündelte
`/sounds/*.mp3`), aber die Powerup-Animationen (Issue 1346) sind stumm. Item-Assets:
drei lokal generierte 64×64-PNGs. Stil: flat/Vektor, Crème, kräftige Outlines.
Kein Tilemap-, Pixel-Art- oder 3D-Bedarf.

## A) Assets / Art

1. **Kenney Assets** — kenney.nl/assets — CC0 — Riesiger Royalty-free-Fundus in
   flat-Cartoon-Ästhetik, stilistisch die nächste Verwandtschaft zu Razzoozle; erste
   Adresse für Item-/UI-Sprites statt Eigenbau. *WP-Skizze: Powerup-Icons gegen
   Kenney-Alternativen vergleichen, SOURCE.md-Eintrag.*
2. **OpenGameArt** — opengameart.org — CC gemischt (je Asset prüfen) — Grösstes freies
   2D-Repository; Ergänzungsquelle, CC0-Filter nutzen.
3. **LPC-Assets** — lpc.opengameart.org — CC-BY-SA/GPL — Konsistentes 2D-Set; Stil eher
   Pixel-RPG, Notnagel.
4. **game-icons.net** — CC-BY — 4000+ Vektor-Icons (Regen, Sonne, Schirm existieren
   dort); SVG passt zum flat-Stil, Attribution nötig.
5. **Iconmonstr** — eigene freie Lizenz — UI-Icons einheitlich; Ergänzung zum
   vorhandenen lucide.
6. **420 Pixel Art Icons** — frei kommerziell — RPG-Icon-Set; Pixel-Look nur bedingt
   passend, Reserve.
7. **Reiner's Tilesets** — frei — 2D-Grafik-Blog; Reserve-Fundus.

## B) Audio / SFX / Musik

8. **jfxr** — jfxr.frozenfractal.com — frei — Browser-SFX-Generator (JS); die Lösung
   für die drei stummen Powerup-Sounds. *WP „powerup-sfx" (bereits dispatcht als
   WP-27): 3 Slots in SOUND_DEFAULTS + Dateien + Trigger im PowerupEffectController.*
9. **ChipTone** — sfbgames.com/chiptone — frei — SFX-Generator mit mehr Klangformung;
   Alternative zu jfxr.
10. **Bfxr** — bfxr.net — frei — Der Original-Generator; Desktop-Variante.
11. **Freesound** — freesound.org — CC je Datei (CC0-Filter!) — Reichere Sounds
    (Podium-Fanfare, Ambient); Lizenz je Datei dokumentieren.
12. **Free Game Sounds** — gamesounds.xyz — royalty-free — Grosses Archiv fertiger
    Game-Sounds; Lizenzlage je Quelle prüfen.
13. **Musopen** — musopen.org — royalty-free — Klassik für Lobby-/Finale-Musik ohne
    Lizenzrisiko.
14. **Audacity** — frei/OSS — Pflichtwerkzeug zum Normalisieren/Trimmen aller SFX vor
    dem Bundling (Lautheits-Konsistenz der Slots).
15. **LMMS** — frei/OSS — Eigene Jingles/Loops, falls Musik-Slots kommen.
16. **MilkyTracker** — frei/OSS — Chiptune-Tracker; nur bei Retro-Musikrichtung.

## C) Editoren / Asset-Pipeline

17. **Inkscape** — frei/OSS — Vektor-Editor; der Razzoozle-Look ist Vektor-flat —
    bester Editor, um generierte Assets nachzuzeichnen oder nativ als SVG zu bauen
    (verlustfrei skalierbar statt 64×64-Raster).
18. **Krita** — frei/OSS — Überarbeitung generierter PNGs (Outlines verstärken,
    Palette anpassen).
19. **GIMP** — frei/OSS — Batch-/Skript-Bildbearbeitung (Resize/Padding reproduzierbar).
20. **Palette Extractor** — pixelpixi.github.io/spritewright/palette-extractor — frei —
    Exakte Farbpalette aus Referenz-Sprites ziehen; perfekt, um generierte Assets an
    die Szenen-Palette anzugleichen (R20-Zusatz: keine teamfremden Farben).
21. **LibreSprite** — frei/OSS — Aseprite-Fork für Sprite-Animationen, falls animierte
    Sheets statt prozeduraler Effekte kommen.
22. **PiskelApp** — frei — Browser-Sprite-Editor; schnelle Korrekturen ohne Installation.
23. **GraphicsGale** — frei — Sprite-Tool (Windows); Reserve.
24. **rx** — frei/OSS — Minimalistischer Pixel-Editor; Reserve.

## D) Sonstiges

25. **Littera** — kvazars.com/littera — frei — Bitmap-Font-Generator; nur relevant,
    falls Pixi-BitmapText für Text-Massen nötig wird (aktuell nicht).

## Bewusst nicht aufgenommen

3D-Sektionen (Quaternius, Poly Pizza, GameAsset, Sketchfab, TextureHaven,
Material Maker): Razzoozle ist reines 2D-Pixi. Tilemap-/Level-Editoren (Tiled, LDtk,
OGMO, Sprite Fusion): Szenen sind prozedural. Pixel Composer: Desktop-Export-Workflow
passt nicht zum prozeduralen Pixi-VFX. Texture-Packer-Klasse: lohnt erst ab deutlich
mehr Sprites. StickyPNG: Lizenzlage unklar — für ein Klassenzimmer-Produkt tabu.
SnowB: kein Bitmap-Font-Bedarf.
