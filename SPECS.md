# SPECS.md — HelixEar (Spiral-Instrument & Gehörtraining, V1)

## 1. Ziel, Laufzeit & Hosting
- **Projektname:** HelixEar
- **Plattform:** Browserbasiert (Zero-Config), Touch, Maus, Tastatur, Trackpad.
- **Hosting:** Statisches Deployment über GitHub Pages (`helix-ear`).
- **Audio-Engine:** Web Audio API (Polyphonie, konfigurierbare Latenz/Buffer-Größe, Limiter).
- **Spätere Ausbaustufen (Out-of-Scope V1):** Native Desktop-Wrappers, DAW-Plugins (AU/VST3/LV2), MIDI In/Out, Scala/MTS-Tuning, umfangreiche Sample-Libraries.

## 2. Multi-Screen & Layout
- **Zwei Ansichten:**
  1. **Spiral-Screen:** Tonhöhen-Spirale (Default: 1 Umdrehung = 1 Oktave, adaptierbar auf z. B. 12-TET, 17-TET, benutzerdefinierte Teilungen).
  2. **Sound/DSP-Screen:** Klangparameter, Modulationen, visuelle Tonkurve.
- **Layout-Modi (konfigurierbar):**
  - **Pop-out / Zwei Fenster:** Synchronisation über `BroadcastChannel` (Fallback: `localStorage`/State-Sync).
  - **Split-View:** Beide Ansichten nebeneinander im selben Fenster.
  - **Tabs:** Umschaltbar innerhalb der Anwendung.

## 3. Eingabe & Interaktion
- **Pointer Events:** Einzeln und kombiniert (Multitouch).
- **Gleichzeitiges Multitouch:** Mehrere Pointer können gleichzeitig aufgesetzt werden (parallele Stimmen/Akkord-Eingabe ohne Sequenzierungszwang).
- **Winkel (Uhrzeigersinn):** Tonhöhe steigt im Uhrzeigersinn.
- **Radial (Zentrum → außen):** Tonale Variation (in Einstellungen konfigurierbar, z. B. Filter-Cutoff, Harmonics, Detune).
- **Snap (magnetisches Einrasten):** In Free Play als Parameter (an/aus, Radius); im Gehörtraining modus-/skalenabhängig.

## 4. Sound/DSP-Parameter & Visualisierung (V1)
- **Quellen:** Oszillator (`sine`, `triangle`, `sawtooth`, `square`), Sub-Oszillator, optional 2. Oszillator (Detune in Cent).
- **Hüllkurve:** ADSR.
- **Filter:** `lowpass`, `bandpass`, `highpass` (Cutoff, Resonance/Q).
- **Glide / Portamento:** Konfigurierbare Übergangszeit.
- **Tuning-Referenz:** Referenzton (Default `A4 = 440 Hz`), optionaler Micro-Offset.
- **Training-Synth:** Default identisch für Vorgabe und Antwort; optional getrennte Profile.
- **Gain-Stacking:** Optionales Auto-Gain bei Polyphonie (z. B. `1 / sqrt(activeVoices)`) plus Limiter.
- **Samples:** In V1 maximal minimal/optional; voller Sample-Support erst V2.
- **Pitch-Tracking & Anzeige-Trennung:**
  - **Spiral-Screen:** Orientierende Darstellung von Vorgabe-Knoten, aktiven Touches und Snap-Markierungen (gerastert oder mit leichtem Offset/Trail gemäß Modus- und Toleranzeinstellungen).
  - **Sound/DSP-Screen:** Exakte Echtzeit-Frequenzkurve (Real-Pitch inkl. Glide, Detune, Vibrato und Radial-Modulation), optional überlagert mit dem Zielknoten als Referenzlinie und Cent-Abweichung.

## 5. Modi

### 5.1 Free Play
- Freies Spielen mit radialer Modulation und optionalem Snap.
- Adaptive Spiralteilung (z. B. 12-TET, 17-TET).

### 5.2 Gehörtraining
1. **Absolutes Gehör:** Einzelne Töne im vorgegebenen Intervall-/Tonraum erkennen.
2. **Relatives Gehör:** Vorgabeton leuchtet auf; Folgeton wird gesucht.
3. **Sequenzen:** Vorgabeton leuchtet auf; Treffer schaltet den nächsten Ton frei/leuchtet ihn auf.
4. **Intervalle (Relativ-Klick):** Erster Klick setzt den Anker; zweiter Klick definiert den relativen Tonabstand (Delta). Multitouch bleibt aktiv.
5. **Akkorde (Relativ-Klick):** Wie Intervalle, angewendet auf Mehrklänge/Akkordqualitäten mit gleichzeitiger Multitouch-Eingabe.

## 6. Bewertung & Toleranzen
- **Punkte-Neutralität (`neutralityCents`, Default `100` Cent):**
  - `0` Cent → `+1.0`, `neutralityCents` → `0.0`, `2 * neutralityCents` → `-1.0`, darunter geclamped auf `-1.0`.
  - Beispiel (`100` Cent): `50` → `+0.5`, `100` → `0.0`, `150` → `-0.5`, `>= 200` → `-1.0`.
- **Knoten- & Oktavprüfung:** Exakter Knoten oder Oktaväquivalenz pro Test konfigurierbar.
- **Fehlversuche (`maxRetriesPerStep`, Default `1`):** Konfigurierbar pro Schritt.

## 7. Persistenz, Datenaustausch & Rechtliches
- **Primärspeicher:** `localStorage` (keine eigene Telemetrie/Cookies in V1).
- **Zusatz (V1):** JSON-Export und -Import für Konfigurationen, eigene Teilungen und Ergebnisse.
- **GitHub Pages / Rechtliches:** Statisches Hosting (GitHub verarbeitet Verbindungsdaten); keine Drittanbieter-Tracker/Fonts in V1; Footer-Links auf Datenschutzerklärung und (falls erforderlich) Impressum einplanen.

## 8. Offene Punkte (vor Implementierung)
- **Hinweis-/Lösungsverhalten nach `maxRetriesPerStep`:** Wiederholung, Lösungsanzeige oder Schwierigkeitsanpassung.
- **JSON-Schema-Versionierung:** Migrationslogik für Export/Import.
- **Spiral-Trail/Offset:** Dauer und Darstellung der Abweichung im Spiral-Screen.
