# Rasterkiste

Parametrische Sortier- und Stapelboxen für den 3D-Druck, direkt im Browser: Boxen im Raster zusammenstellen, live in 3D prüfen und als STL oder 3MF exportieren.

*Parametric stackable storage bins for 3D printing (Gridfinity & custom grid). Runs fully in the browser, exports STL/3MF.*

## Funktionen

- **Zwei Stapelsysteme**
  - **Gridfinity:** Raster 42 mm, Höhe in 7-mm-Einheiten, passt auf Standard-Grundplatten. Stapellippe optional.
  - **Eigenes Raster:** frei wählbares Rastermaß. Jede Box steckt mit einem umlaufenden Fuß in einer gleich großen Box darunter, ganz ohne Grundplatte.
- **Stützenfrei druckbar:** Alle Schrägen sind 45°. Die Füße sind hohl, das spart Material. Der Innenboden geht über eine Schräge mit Radius ohne Stufe in die Wand über.
- **Rasterplan:** Boxen aufziehen, an die gewählte Box anfügen, mit Maus (im Plan oder in 3D) oder Pfeiltasten verschieben.
- **Pro Box:** Breite, Tiefe, Höhe, Zwischenwände in X und Y. **Für alle Boxen:** Wand-, Boden- und Trennwandstärke, Bodenradius, Fußhöhe, Stapelspiel, Eckradius.
- **Schublade als Rahmen:** Innenmaß eingeben, die App zeigt passende Rasterfelder, Restmaß und zu hohe Boxen.
- **Stückliste** mit Außenmaßen, Gewicht und Filamentbedarf (PLA).
- **Export:** ZIP mit einer Datei pro Boxtyp (STL oder 3MF) und Stückzahl im Dateinamen, dazu Stückliste (CSV) und Layout (JSON). Layouts lassen sich speichern und wieder laden, als JSON oder direkt aus dem Export-ZIP.

## Schnellstart

```bash
npm install
npm run dev        # Entwicklungsserver auf http://localhost:5173
npm test           # Geometrie-Tests (Node ≥ 20)
npm run build      # statischer Build nach dist/
```

## Betrieb

**GitHub Pages:** Der Workflow `.github/workflows/ci.yml` testet und baut bei jedem Push. Auf `master` veröffentlicht er nach `dist/` auf Pages. Einmalig unter *Settings → Pages → Source* „GitHub Actions“ auswählen.

**Docker (selbst gehostet):**

```bash
docker build -t rasterkiste .
docker run -d -p 8080:80 rasterkiste
```

Der Build ist rein statisch und kann auch in jedes andere Webserver-Verzeichnis kopiert werden. Der Server muss `.wasm`-Dateien als `application/wasm` ausliefern. Aktuelle nginx-Versionen tun das von sich aus.

## Aufbau

| Pfad | Inhalt |
|---|---|
| `src/geom.js` | Geometriekern: Profile, Füße, Lippe, Boden, Trennwände; STL-, 3MF- und ZIP-Export. Ohne DOM nutzbar, auch in Node. |
| `src/app.js` | Oberfläche: Rasterplan (SVG), 3D-Vorschau (Three.js), Stückliste, Speichern/Laden |
| `index.html` | Seitenstruktur und Styles |
| `test/` | Prüft für typische Parameter, dass jede Box ein geschlossener, fehlerfreier Körper ist |

Die Booleschen Operationen übernimmt [Manifold](https://github.com/elalish/manifold) als WebAssembly, die Vorschau [Three.js](https://threejs.org).

### Geometrie in Kürze

Profile werden als Liste `[z, inset]` beschrieben, also Höhe und Abstand nach innen von der Außenkontur. Aus einem Profil entsteht per Hülle gestapelter Rundrechtecke ein Körper. Die Innenkontur ist das Außenprofil, um die Wandstärke ins Material versetzt. So bleibt die Wand überall mindestens so dick wie eingestellt. Weil sich alle Hohlräume nach oben weiten oder senkrecht verlaufen, entstehen keine Überhänge.

## Hinweise zum Druck

- Ohne Stützen drucken, Boden auf dem Druckbett.
- Startwerte: 0,4-mm-Düse, 0,2 mm Schichthöhe, Wandstärke 1,2 mm (3 Perimeter).
- Das Stapelspiel im eigenen Raster (Standard 0,25 mm) hängt vom Drucker ab. Ein Probedruck mit zwei kleinen Boxen lohnt sich.

## Ideen

- Verbinder zwischen Boxen: Schwalbenschwanz-Nuten im Fuß auf der Mitte jeder Rasterkante
- Beschriftungsfeld, Griffmulde, Magnetlöcher, Deckel
- Boxen in der Schublade zentrieren

## Lizenz

[MIT](LICENSE). Gridfinity ist ein offenes System von Zack Freedman (ebenfalls MIT). Manifold steht unter Apache 2.0, Three.js unter MIT.
