# SlotTrack (`v0.3.0`)

Interaktive, statische GitHub-Pages-Web-App zum Planen, Randomisieren und physikbasierten 3D-Fahren von Slotcar-Strecken — zweisprachig auf **Deutsch & Englisch**.

*Interactive, zero-build GitHub Pages web app for planning, randomizing, and physics-based 3D driving of slotcar tracks — bilingual in **German & English**.*

## Unterstützte Systeme / Supported Systems
- **SCX** — SCX Original / Classic (Analog, 1:32) & **SCX Advance** (Digital, 1:32)
- **Carrera** — Evolution (1:24/1:32), **Digital 132 / 124**, sowie **GO!!! / Digital 143** (1:43)
- **Scalextric** — Sport / ARC (Analog, 1:32) & **Digital / ARC PRO** (1:32)
- **Ninco** — Analog (1:32) & **N-Digital** (1:32)

## Funktionen / Features
- **2D-Streckenplaner:** Exakte Millimeter-Geometrie, mehrspurig (`2 / 4 / 6 / 8` Spuren), Außen- & Innenrandstreifen mit zulaufenden Endstücken und Leitplanken, Brücken/Überführungen, Weichen, Boxengassen, Raummaße & Live-Spurlängen, Stückliste (BOM), Undo/Redo, JSON-Import/Export und URL-Link-Teilen (`#track=...`).
- **Raumdesigner:** Raummaße (`B × T` in m) sowie Hindernisse/Möbel auf einem 10-cm-Raster einzeichnen (Vorlagen: Rechteck, L-Raum, U-Tisch, Säule).
- **Teilebestand & Zufallsgenerator:** Eigenen Teilevorrat eintragen und geschlossene Rundkurse (inkl. optionaler Brücken/Überführungen, Randstreifen & Raumeinpassung) im Stil von `luuke42/omegasim` erzeugen.
- **Physikbasierte 3D-Fahrt:**
  - Echte 2-DOF-Lagrangian/Newton-Euler-Slotcar-Physik (`1000 Hz` Fixed-Timestep): Leitkiel im Slot mit gekoppelter Massenmatrix (Geradeziehen beim Gasgeben & exakte Impulserhaltung an Kurvenübergängen), Hinterradantrieb über eine starre Hinterachse, freilaufende Vorderräder, dynamische Längs-/Quer-Gewichtsverlagerung, kombinierter Pacejka/Brush-Reifenschlupf, Randstreifen-Grip vs. Abkante, Magnet-Abtrieb & seitliche Schienenzentrierung, Brücken-Steigung & Überhöhung, Abflug-Simulation und Leitplanken-Kontakt.
  - Einstellbare Fahrzeugparameter: **Magnetkraft**, **Gewicht**, **Geschwindigkeit**, **Maximaler Driftwinkel**, **Abflüge deaktivieren**, **Position des Leitkiels** und aktive Spur.
  - 7 Kameramodi (Verfolger, Nah, Motorhaube, Fahrer am Rand, Von oben, TV, Frei) + Kamera-Einstellungen (FOV, Abstand, Höhe, Dämpfung, dynamisches Tempo-FOV, Bodenoberfläche).
  - Automatische Fallback-Wiederherstellung mit dem fotobasierten SCX-Rundkurs (`scx-fallback-floor`, Foto `33224.jpg`), Geometrie-Wiederherstellung beim Reload (`localStorage` / `#track=`), WebGL-Schutz & Fehler-Overlay (kein schwarzer Bildschirm).
  - Steuerung für **PC** (`W`/`↑`, `S`/`↓`, `Space`/`E` Weiche, `C` Kamera, `R` Smart-Reset / `Shift+R` Start, Gamepad API inkl. `B`/`Select` Reset) und **Handy** (proportionaler vertikaler Daumen-Handregler + daumenerreichbare `↺ Reset`-Taste).
- **Komplett auf Deutsch & Englisch (`DE | EN`)**.

## Lokal starten / Run Locally
```powershell
.\serve.ps1
```
Oder mit jedem beliebigen statischen Webserver (`python -m http.server 8080`). Kein Node.js / Build-Schritt nötig.

## GitHub Pages Deployment
Repository auf GitHub pushen — der Workflow [`.github/workflows/pages.yml`](.github/workflows/pages.yml) veröffentlicht das Repo automatisch über GitHub Pages (`Settings → Pages → Source: GitHub Actions`).

## Lizenzen & Quellen / Credits & Licenses
- **3D-Fahrzeugmodell (`Vulture V5.R`):** aus [luuke42/omegasim](https://github.com/luuke42/omegasim) (ursprünglich *Speed Dreams*, `data/cars/models/v5r_dl`). Modell & Texturen: **Free Art License 1.3** ([`assets/cars/v5r/LIZENZ.txt`](assets/cars/v5r/LIZENZ.txt)).
- **Three.js r170:** vendored unter `lib/three.module.min.js` (**MIT License**).
- **Zufallsgenerator & Raum-Einpassung:** Konzept inspiriert von `luuke42/omegasim` (`60-track.js`, `60b-raum.js`).
