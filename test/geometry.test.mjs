// Prüft, dass der Geometriekern für typische Parameter geschlossene,
// fehlerfreie Körper erzeugt und die Exporte gültig sind.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import Module from 'manifold-3d';
import { buildBox, meshArrays, toSTL, to3MF, zipFiles, unzipText } from '../src/geom.js';

const M = await Module(); M.setup();

const CASES = {
  'Gridfinity 1×1, 3u': { nx: 1, ny: 1, heightU: 3, divX: 0 },
  'Gridfinity 2×1, Lippe, 1 Wand': { nx: 2, ny: 1, heightU: 6, divX: 1 },
  'Gridfinity 3×2 ohne Lippe': { nx: 3, ny: 2, heightU: 4, lip: false, divX: 2, divY: 1 },
  'Gridfinity flacher Boden': { nx: 2, ny: 2, floorMode: 'flat', divX: 1, divY: 1 },
  'Gridfinity Bodenradius 0': { nx: 1, ny: 2, floorR: 0 },
  'Gridfinity dicke Wand': { nx: 2, ny: 1, wall: 2.5, floor: 2 },
  'Eigenes Raster 50 mm 2×2': { system: 'custom', grid: 50, nx: 2, ny: 2, heightMm: 40, divX: 1, divY: 1 },
  'Eigenes Raster klein': { system: 'custom', grid: 20, nx: 1, ny: 1, heightMm: 15, divX: 0 },
  'Eigenes Raster hoher Fuß': { system: 'custom', grid: 60, nx: 3, ny: 1, heightMm: 80, footH: 8, radius: 8 }
};

for (const [name, prm] of Object.entries(CASES)) {
  test(name, () => {
    const { manifold, info } = buildBox(M, prm);
    try {
      assert.equal(manifold.status(), 'NoError');
      assert.equal(manifold.genus(), 0, 'Körper muss geschlossen und lochfrei sein');
      assert.ok(info.volume > 0);
      assert.ok(info.zFloor >= (prm.floor ?? 1) - 1e-6, 'Boden nicht dünner als eingestellt');
      assert.ok(info.usableH > info.zFloor, 'nutzbare Höhe positiv');
      assert.ok(info.compW > 0 && info.compD > 0, 'Fächer haben Fläche');
    } finally { manifold.delete(); }
  });
}

test('STL und 3MF sind gültig', async () => {
  const { manifold } = buildBox(M, { nx: 2, ny: 1 });
  const a = meshArrays(manifold); manifold.delete();
  const stl = toSTL(a), n = new DataView(stl.buffer).getUint32(80, true);
  assert.equal(stl.length, 84 + n * 50);
  const mf = to3MF(a, 'test');
  assert.equal(new DataView(mf.buffer).getUint32(0, true), 0x04034b50, '3MF ist ein ZIP');
  const zip = await zipFiles([['a.stl', stl], ['b.txt', 'hallo']]);
  assert.equal(new DataView(zip.buffer).getUint32(0, true), 0x04034b50);
});

test('Layout lässt sich aus dem Export-ZIP lesen', async () => {
  const layout = JSON.stringify({ app: 'rasterkiste', boxes: [{ x: 0, y: 0, nx: 2, ny: 1 }] });
  const zip = await zipFiles([['box.stl', new Uint8Array(5000)], ['rasterkiste_layout.json', layout]]);
  assert.equal(await unzipText(zip, 'layout.json'), layout);
  assert.equal(await unzipText(zip, 'fehlt.json'), null);
});
