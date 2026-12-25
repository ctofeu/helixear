# ROADMAP.md — Schlachtplan HelixEar (V1)

> Grundlage: [SPECS.md](./SPECS.md) · Hosting: GitHub Pages (`public/` über `.github/workflows/deploy-pages.yml`)
> Architektur: Zero-Dependency ES Modules im Browser (keine externen npm-Pakete, keine Drittanbieter-Fonts oder Tracker).
> Arbeitsweise: Vor jedem weiteren Schritt erfolgt eine kurze Zusammenfassung, ein Git-Commit und die explizite Bestätigung durch den Nutzer.

## Fortschritt

- [x] **Schritt 1 — Fundament, Domänen-Kern & Projektgerüst**
  - `ROADMAP.md`, `package.json` (ohne `build`-Skript für direkten `public/`-Rollout), lokaler Dev-Server (`scripts/dev-server.mjs`)
  - Seiteneffektfreier Domänen-Kern unter `public/src/core/`: `tuning.js`, `scoring.js`, `state.js`
  - Minimales App-Shell-Gerüst unter `public/` (`index.html`, `styles/main.css`, `src/main.js`)
  - Unit-Tests mit `node:test` unter `tests/`
- [x] **Schritt 2 — Polyphone Web-Audio-Synth- & DSP-Engine**
  - Stimmenverwaltung (Oszillator `sine`/`triangle`/`sawtooth`/`square`, Sub-Oszillator, optionaler 2. Oszillator mit Cent-Detune)
  - ADSR-Hüllkurve, Filter (`lowpass`/`bandpass`/`highpass`, Cutoff & Q), Glide/Portamento
  - Tuning-Referenz (`A4 = 440 Hz` + Micro-Offset), Auto-Gain (`1 / sqrt(activeVoices)`), Limiter
  - Getrennte/identische Synth-Profile für Vorgabe & Antwort sowie Real-Pitch-Telemetry-Hook
- [x] **Schritt 3 — Interaktiver Spiral-Screen & Free Play**
  - Canvas-2D-Spirale (Default: 1 Umdrehung = 1 Oktave, umschaltbar auf 12-TET, 17-TET, 19-TET, 24-TET und benutzerdefinierte Teilungen)
  - Gleichzeitiges Multitouch via Pointer Events (parallele Stimmen/Akkorde), Maus, Trackpad & Tastatur
  - Winkel im Uhrzeigersinn = steigende Tonhöhe, radiale Achse = konfigurierbare Klangmodulation
  - Magnetischer Snap (ein/aus, Radius), Trail-/Offset-Anzeige
- [x] **Schritt 4 — Sound/DSP-Screen & Echtzeit-Tonkurve**
  - Steuerelemente für alle V1-DSP-Parameter, Tuning-Referenz und Profilwahl
  - Live-Frequenzkurve (Real-Pitch inkl. Glide, Detune, Vibrato und Radial-Modulation)
  - Optionale Referenzlinie des Zielknotens und Anzeige der Cent-Abweichung
- [x] **Schritt 5 — Multi-Screen-Layout & Synchronisation**
  - Konfigurierbare Layout-Modi: Split-View, Tabs und Pop-out (zwei Fenster)
  - Zustandssynchronisation zwischen Fenstern via `BroadcastChannel` mit `localStorage`-Fallback
- [x] **Schritt 6 — Gehörtraining-Engine (alle 5 Modi)**
  - Absolutes Gehör, Relatives Gehör, Sequenzen
  - Intervalle & Akkorde mit Relativ-Klick (Anker + Delta) und gleichzeitiger Multitouch-Eingabe
  - Bewertung gemäß `neutralityCents` (`0 → +1.0`, `neutralityCents → 0.0`, `≥ 2 × neutralityCents → -1.0`), Oktaväquivalenz und `maxRetriesPerStep`
- [x] **Schritt 7 — Persistenz, JSON-Export/Import & Teilungs-Editor**
  - Automatisches Speichern/Laden über `localStorage`
  - JSON-Export & -Import inkl. Schema-Validierung/Migration für Konfigurationen, eigene Teilungen und Ergebnisse
  - Editor für eigene Oktavteilungen und Ergebnis-Übersicht
- [x] **Schritt 8 — Rechtliches, Barrierefreiheit, Feinschliff & Rollout-Check**
  - Datenschutz- & Impressum-Seiten (ohne Tracker/Drittanbieter-Ressourcen) inkl. Footer-Links
  - Touch-, Tastatur- und Kontrast-/Barrierefreiheitsprüfung
  - Finale Prüfung für GitHub Pages (`https://ctofeu.github.io/helixear/`)

## Ausbaustufen V1.1 / V1.2 & V2

- [x] **V1.1 — Multi-Tab-Seitenpanel, Sound-Presets, Akkord-Filter, Auswertung & PWA**
  - Rechts umschaltbare Tabs (`Sound / DSP`, `Gehörtraining`, `Teilungen`) in Split-View
  - 6 Sound-Presets, Akkord-Filter & Umkehrungen, Auto-Weiter, Schwächen-Auswertung
  - `manifest.webmanifest` & Service Worker (`public/sw.js`)
- [x] **V1.2 — Schwächen-Training & Übungs-Presets**
  - Direktes Üben schwächster Intervalle/Akkorde aus der Auswertung
  - 5 vordefinierte Trainings-Presets (`public/src/training/presets.js`)
- [x] **V2.1 — Scala (`.scl`) & `.kbm` Tuning-Import**
- [ ] **V2.2 — Web MIDI In/Out (inkl. 14-Bit Pitch-Bend)**
- [ ] **V2.3 — MIT-lizenzierte Open-Source-Samples & eigener Sample-Upload**

## Festgelegte V1-Defaults (offene Punkte aus `SPECS.md` Abschnitt 8)

1. **Verhalten nach `maxRetriesPerStep` (`retryExhaustedBehavior`):**
   - Standard: `reveal` (Lösung kurz hervorheben und zum nächsten Schritt wechseln)
   - Alternativ konfigurierbar: `repeat` (Schritt wiederholen) oder `adaptive` (Toleranz temporär anheben)
2. **JSON-Schema-Versionierung:**
   - Export-Envelope: `{ app: "HelixEar", schemaVersion: 1, exportedAt, data }`
   - Zentrale `migrateState()`-Pipeline in `public/src/core/state.js` mit Validierung und Grenzwert-Clamping
3. **Spiral-Trail / Offset-Anzeige:**
   - Konfigurierbar über `input.showSpiralTrail` (`true`), `input.trailDurationMs` (`1800`) und `input.showCentOffsetOnSpiral` (`true`)

## Architektur-Grundsätze

- **Statische Auslieferung aus `public/`:** Alle Browser-Dateien liegen unter `public/`. `package.json` besitzt bewusst kein `build`-Skript, damit `.github/workflows/deploy-pages.yml` direkt `public/` auf GitHub Pages veröffentlicht und Entwicklungswerkzeuge (`scripts/`, `tests/`, `ROADMAP.md`) außen vor bleiben.
- **Relative Pfade:** Alle Assets und ES-Module werden relativ referenziert (`./styles/...`, `./src/...`), damit die App unter `/helixear/` genauso funktioniert wie lokal unter `/`.
- **Saubere Trennung:** Reine Logik liegt unter `public/src/core/` und ist ohne Browser-DOM direkt in Node (`npm test`) testbar.
