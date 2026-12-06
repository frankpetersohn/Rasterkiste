// Rasterkiste – Geometriekern für parametrische Stapelboxen
// SPDX-License-Identifier: MIT
// Geometriekern für parametrische Stapelboxen (Manifold-3D)
// Koordinaten: x = Breite, y = Tiefe, z = Höhe, Ursprung Mitte Boxboden.
// Profile werden als Liste [z, inset] beschrieben: inset = Abstand nach innen
// von der Außenkontur. Alle Schrägen sind 45°, also stützenfrei druckbar.

export const DEFAULTS = {
  system: 'gridfinity',   // 'gridfinity' | 'custom'
  grid: 42,               // Rastermaß in mm (Gridfinity fest 42)
  nx: 2, ny: 1,           // Breite / Tiefe in Rastereinheiten
  heightU: 6,             // Gridfinity: Höhe in 7-mm-Einheiten
  heightMm: 50,           // Eigenes System: Höhe in mm
  wall: 1.2, floor: 1.0,
  divX: 1, divY: 0, divT: 1.0,
  lip: true,              // Gridfinity-Stapellippe
  footH: 4,               // Eigenes System: Höhe des Stapelfußes
  clearance: 0.25,        // Spiel zwischen gestapelten Boxen
  radius: 3.75,           // Eckradius außen
  floorR: 2,              // Radius an Boden/Schräge/Wand
  floorMode: 'slope',     // Gridfinity: 'slope' (materialsparend) | 'flat' (eben über alle Felder)
  segs: 32
};

const GF = { gap: 0.5, unit: 7, foot: [[0, 2.95], [0.8, 2.15], [2.6, 2.15], [4.75, 0]],
  socket: [[0, 2.85], [0.7, 2.15], [2.5, 2.15], [4.65, 0]], lipCut: 0.5 };

// Innenprofil: Außenprofil um t ins Material versetzt, ab Bodenhöhe fl.
export function offsetProfile(P, t, fl) {
  const pts = P.concat([[P[P.length - 1][0] + 1000, P[P.length - 1][1]]]);
  const lines = [];
  for (let k = 0; k < pts.length - 1; k++) {
    const [z0, i0] = pts[k], [z1, i1] = pts[k + 1];
    const dx = i1 - i0, dy = z1 - z0, L = Math.hypot(dx, dy);
    const n = [dy / L, -dx / L];                // Normale Richtung Material (+inset)
    lines.push({ p: [i0 + t * n[0], z0 + t * n[1]], d: [dx / L, dy / L] });
  }
  const inter = (a, b) => {
    const den = a.d[0] * b.d[1] - a.d[1] * b.d[0];
    const s = ((b.p[0] - a.p[0]) * b.d[1] - (b.p[1] - a.p[1]) * b.d[0]) / den;
    return [a.p[0] + s * a.d[0], a.p[1] + s * a.d[1]];
  };
  const verts = [];
  for (let k = 0; k < lines.length - 1; k++) verts.push(inter(lines[k], lines[k + 1]));
  const out = [];
  for (let k = 0; k < lines.length; k++) {
    const zLo = k === 0 ? -Infinity : verts[k - 1][1];
    const zHi = k === lines.length - 1 ? Infinity : verts[k][1];
    if (!out.length && fl <= zHi) {
      const L = lines[k], s = (Math.max(fl, zLo) - L.p[1]) / L.d[1];
      out.push([Math.max(fl, zLo), L.p[0] + s * L.d[0]]);
    }
    if (out.length && k < lines.length - 1 && verts[k][1] > out[out.length - 1][0] + 1e-6)
      out.push([verts[k][1], verts[k][0]]);
  }
  return out;  // [[z, inset], ...]; letzter Punkt: Beginn der senkrechten Innenwand
}

// Inset des Innenprofils bei Höhe z (Infinity unterhalb des Bodens)
function insetAt(ip, z) {
  if (z < ip[0][0] - 1e-9) return Infinity;
  for (let k = 0; k < ip.length - 1; k++) {
    const [z0, i0] = ip[k], [z1, i1] = ip[k + 1];
    if (z <= z1) return i0 + (i1 - i0) * (z - z0) / (z1 - z0 || 1);
  }
  return ip[ip.length - 1][1];
}

// Rundet die Knicke eines Profils [z, inset] mit Radius r ab.
// Bei Kehlen (Knick ins Material) kommt nur Material hinzu: Wandstärke bleibt.
export function filletProfile(P, r, N = 8) {
  if (r <= 0.05) return P;
  const out = [P[0]];
  for (let k = 1; k < P.length - 1; k++) {
    const A = [P[k - 1][1], P[k - 1][0]], B = [P[k][1], P[k][0]], C = [P[k + 1][1], P[k + 1][0]];
    const la = Math.hypot(B[0] - A[0], B[1] - A[1]), lc = Math.hypot(C[0] - B[0], C[1] - B[1]);
    const u = [(B[0] - A[0]) / la, (B[1] - A[1]) / la], v = [(C[0] - B[0]) / lc, (C[1] - B[1]) / lc];
    const phi = Math.acos(Math.max(-1, Math.min(1, u[0] * v[0] + u[1] * v[1])));
    if (phi < 1e-3) { out.push(P[k]); continue; }
    const rr = Math.min(r, 0.45 * Math.min(la, lc) / Math.tan(phi / 2));
    const d = rr * Math.tan(phi / 2);
    const T1 = [B[0] - u[0] * d, B[1] - u[1] * d], T2 = [B[0] + v[0] * d, B[1] + v[1] * d];
    let n = [v[0] - u[0], v[1] - u[1]]; const nl = Math.hypot(n[0], n[1]); n = [n[0] / nl, n[1] / nl];
    const c = [T1[0] + 0, T1[1] + 0];
    const dist = rr / Math.cos(phi / 2);
    c[0] = B[0] + n[0] * dist; c[1] = B[1] + n[1] * dist;
    let a0 = Math.atan2(T1[1] - c[1], T1[0] - c[0]), a1 = Math.atan2(T2[1] - c[1], T2[0] - c[0]);
    let da = a1 - a0; while (da > Math.PI) da -= 2 * Math.PI; while (da < -Math.PI) da += 2 * Math.PI;
    for (let j = 0; j <= N; j++) {
      const an = a0 + da * j / N;
      out.push([c[1] + rr * Math.sin(an), c[0] + rr * Math.cos(an)]);
    }
  }
  out.push(P[P.length - 1]);
  return out;
}

// Innenboden ohne Stufe: dünner Boden auf Höhe fl, dann eine 45°-Schräge, die
// außerhalb des Mindestwand-Profils ip bleibt, bis zur senkrechten Wand.
// Knicke mit Radius r abgerundet. Hohlraum weitet sich nach oben: stützenfrei.
export function floorLayers(ip, t, fl, r) {
  const C = Math.max(...ip.map(([z, i]) => z + i));
  const X = C - fl, zw = C - t;
  const P = [[fl, X + r + 2], [fl, X], [zw, t], [zw + r + 2, t]];
  return filletProfile(P, r);
}

export function buildBox(M, prm) {
  const p = { ...DEFAULTS, ...prm };
  const { Manifold, CrossSection } = M;
  const seg = p.segs;
  const eps = 0.01;
  const parts = [];        // für Aufräumen (WASM-Speicher)
  const keep = (m) => (parts.push(m), m);

  const rrect = (w, h, r) => {
    r = Math.max(0.3, Math.min(r, w / 2 - 0.05, h / 2 - 0.05));
    const sq = CrossSection.square([Math.max(w - 2 * r, 0.01), Math.max(h - 2 * r, 0.01)], true);
    const cs = sq.offset(r, 'Round', 2, seg); sq.delete(); return cs;
  };
  const slab = (w, h, r, z, cx = 0, cy = 0) => {
    const cs = rrect(w, h, r);
    const m = keep(cs.extrude(eps).translate([cx, cy, z])); cs.delete(); return m;
  };
  // Körper aus Profil-Lagen [z, inset] über einem Rechteck w×h
  const loft = (layers, w, h, R, cx = 0, cy = 0) => {
    const segs = [];
    for (let k = 0; k < layers.length - 1; k++) {
      const [z0, i0] = layers[k], [z1, i1] = layers[k + 1];
      const a = slab(w - 2 * i0, h - 2 * i0, R - i0, z0, cx, cy);
      const b = slab(w - 2 * i1, h - 2 * i1, R - i1, z1 - eps, cx, cy);
      segs.push(keep(Manifold.hull([a, b])));
    }
    return keep(Manifold.union(segs));
  };

  const gf = p.system === 'gridfinity';
  const G = gf ? 42 : p.grid;
  const W = p.nx * G - GF.gap, D = p.ny * G - GF.gap, R = gf ? 3.75 : p.radius;
  const t = p.wall, fl = p.floor;
  let outer, inner, divTop, H, total;
  const info = {};

  if (gf) {
    H = p.heightU * GF.unit;
    const fh = GF.foot[GF.foot.length - 1][0];
    const zb = H;                                    // Unterkante Stapelmulde
    total = p.lip ? zb + GF.socket[3][0] - GF.lipCut : H;
    // Außen: Füße pro Rasterfeld + Korpus
    const cell = G - GF.gap, feet = [], pockets = [];
    const ip = offsetProfile(GF.foot, t, fl);
    const flat = p.floorMode === 'flat';
    const fR = Math.max(0, p.floorR);
    let cl = null, zc;
    if (flat) {
      const zf = Math.max(fh + fl, ip[ip.length - 1][0]);
      cl = filletProfile([[zf, t + fR + 2], [zf, t], [zf + fR + 2, t]], fR);
    } else {
      cl = floorLayers(ip, t, fl, fR);
    }
    zc = cl[cl.length - 1][0];
    info.zFloor = cl[0][0];
    for (let ix = 0; ix < p.nx; ix++) for (let iy = 0; iy < p.ny; iy++) {
      const cx = (ix - (p.nx - 1) / 2) * G, cy = (iy - (p.ny - 1) / 2) * G;
      feet.push(loft(GF.foot, cell, cell, R, cx, cy));
      if (!flat) pockets.push(loft(cl.concat([[zc + 0.3, t]]), cell, cell, R, cx, cy));
    }
    if (flat) pockets.push(loft(cl.concat([[zc + 0.3, t]]), W, D, R));
    feet.push(loft([[fh - eps, 0], [total, 0]], W, D, R));
    outer = keep(Manifold.union(feet));
    // Innen: Fußtaschen + Hohlraum (+ 45°-Übergang zur Lippe)
    const cav = [[zc, t]];
    if (p.lip) {
      const s0 = GF.socket[0][1];
      cav.push([zb - (s0 - t), t], [zb, s0]);
      pockets.push(loft(GF.socket.map(([z, i]) => [zb + z, i]).concat([[total + 1, 0]]), W, D, R));
      divTop = zb - 0.5; info.stackZ = zb - 0.1;
    } else { cav.push([total + 1, t]); divTop = H; info.stackZ = H; }
    pockets.push(loft(cav, W, D, R));
    inner = keep(Manifold.union(pockets));
  } else {
    H = p.heightMm; total = H;
    const a = t + p.clearance, hf = Math.max(p.footH, a + 1);
    const foot = [[0, a], [hf - a, a], [hf, 0]];
    outer = loft(foot.concat([[total, 0]]), W, D, R);
    const ip = offsetProfile(foot, t, fl);
    const cl = floorLayers(ip, t, fl, Math.max(0, p.floorR));
    inner = loft(cl.concat([[total + 1, t]]), W, D, R);
    divTop = H - (hf - a) - p.clearance - 0.5;
    info.stackZ = H - hf + a - p.clearance; info.zFloor = cl[0][0];
  }

  let body = keep(outer.subtract(inner));

  // Trennwände: gleichmäßig verteilt, an Außenkontur beschnitten
  const walls = [];
  const Wi = W - 2 * t, Di = D - 2 * t;
  for (let k = 1; k <= p.divX; k++) {
    const x = -Wi / 2 + k * Wi / (p.divX + 1);
    walls.push(keep(Manifold.cube([p.divT, D, divTop], false).translate([x - p.divT / 2, -D / 2, 0])));
  }
  for (let k = 1; k <= p.divY; k++) {
    const y = -Di / 2 + k * Di / (p.divY + 1);
    walls.push(keep(Manifold.cube([W, p.divT, divTop], false).translate([-W / 2, y - p.divT / 2, 0])));
  }
  if (walls.length) {
    const wu = keep(Manifold.union(walls));
    const clip = keep(wu.intersect(outer));
    body = keep(body.add(clip));
  }

  const result = body.translate([0, 0, 0]);
  for (const m of parts) { try { m.delete(); } catch (e) {} }
  const vol = result.volume();
  Object.assign(info, { W, D, H: total, volume: vol, tris: result.numTri(),
    compX: p.divX + 1, compY: p.divY + 1,
    compW: (Wi - p.divX * p.divT) / (p.divX + 1), compD: (Di - p.divY * p.divT) / (p.divY + 1),
    usableH: divTop });
  return { manifold: result, info };
}

// ---------- Export ----------
export function meshArrays(manifold) {
  const m = manifold.getMesh();
  return { pos: m.vertProperties, np: m.numProp, tri: m.triVerts };
}

export function toSTL({ pos, np, tri }) {
  const n = tri.length / 3, buf = new ArrayBuffer(84 + n * 50), dv = new DataView(buf);
  const hdr = 'Rasterkiste';
  for (let i = 0; i < hdr.length; i++) dv.setUint8(i, hdr.charCodeAt(i));
  dv.setUint32(80, n, true);
  let o = 84;
  for (let f = 0; f < n; f++) {
    const v = [0, 1, 2].map(k => { const i = tri[f * 3 + k] * np; return [pos[i], pos[i + 1], pos[i + 2]]; });
    const u = v[1].map((c, i) => c - v[0][i]), w = v[2].map((c, i) => c - v[0][i]);
    let nx = u[1] * w[2] - u[2] * w[1], ny = u[2] * w[0] - u[0] * w[2], nz = u[0] * w[1] - u[1] * w[0];
    const L = Math.hypot(nx, ny, nz) || 1;
    for (const c of [nx / L, ny / L, nz / L]) { dv.setFloat32(o, c, true); o += 4; }
    for (const vv of v) for (const c of vv) { dv.setFloat32(o, c, true); o += 4; }
    o += 2;
  }
  return new Uint8Array(buf);
}

export function to3MF({ pos, np, tri }, name = 'Rasterkiste') {
  const nv = pos.length / np, V = [], T = [];
  for (let i = 0; i < nv; i++) V.push(`<vertex x="${pos[i*np].toFixed(4)}" y="${pos[i*np+1].toFixed(4)}" z="${pos[i*np+2].toFixed(4)}"/>`);
  for (let f = 0; f < tri.length / 3; f++) T.push(`<triangle v1="${tri[f*3]}" v2="${tri[f*3+1]}" v3="${tri[f*3+2]}"/>`);
  const model = `<?xml version="1.0" encoding="UTF-8"?>
<model unit="millimeter" xml:lang="de-DE" xmlns="http://schemas.microsoft.com/3dmanufacturing/core/2015/02">
<metadata name="Title">${name}</metadata><metadata name="Application">Rasterkiste</metadata>
<resources><object id="1" type="model" name="${name}"><mesh><vertices>${V.join('')}</vertices><triangles>${T.join('')}</triangles></mesh></object></resources>
<build><item objectid="1"/></build></model>`;
  const ct = `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="model" ContentType="application/vnd.ms-package.3dmanufacturing-3dmodel+xml"/></Types>`;
  const rels = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Target="/3D/3dmodel.model" Id="rel0" Type="http://schemas.microsoft.com/3dmanufacturing/2013/01/3dmodel"/></Relationships>`;
  return zipStore([['[Content_Types].xml', ct], ['_rels/.rels', rels], ['3D/3dmodel.model', model]]);
}

// ZIP mit Deflate (CompressionStream), sonst unkomprimiert
// Liest aus einem ZIP die erste Datei, deren Name auf `suffix` endet, als Text.
// Unterstützt gespeicherte (0) und Deflate-komprimierte (8) Einträge.
export async function unzipText(bytes, suffix) {
  const u8 = bytes instanceof Uint8Array ? bytes : new Uint8Array(bytes);
  const dv = new DataView(u8.buffer, u8.byteOffset, u8.byteLength);
  let eocd = -1;
  for (let i = u8.length - 22; i >= Math.max(0, u8.length - 65557); i--) if (dv.getUint32(i, true) === 0x06054b50) { eocd = i; break; }
  if (eocd < 0) throw new Error('Keine gültige ZIP-Datei');
  let p = dv.getUint32(eocd + 16, true);
  const n = dv.getUint16(eocd + 10, true), dec = new TextDecoder();
  for (let k = 0; k < n; k++) {
    if (dv.getUint32(p, true) !== 0x02014b50) break;
    const meth = dv.getUint16(p + 10, true), csize = dv.getUint32(p + 20, true);
    const nl = dv.getUint16(p + 28, true), el = dv.getUint16(p + 30, true), cl = dv.getUint16(p + 32, true);
    const off = dv.getUint32(p + 42, true), name = dec.decode(u8.subarray(p + 46, p + 46 + nl));
    if (name.toLowerCase().endsWith(suffix)) {
      const start = off + 30 + dv.getUint16(off + 26, true) + dv.getUint16(off + 28, true);
      const data = u8.subarray(start, start + csize);
      if (meth === 0) return dec.decode(data);
      if (meth === 8) {
        const ds = new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
        return await new Response(ds).text();
      }
      throw new Error('Nicht unterstützte ZIP-Kompression');
    }
    p += 46 + nl + el + cl;
  }
  return null;
}

export async function zipFiles(files) {
  const out = [];
  for (const [name, data] of files) {
    const raw = typeof data === 'string' ? new TextEncoder().encode(data) : data;
    let comp = null;
    if (typeof CompressionStream !== 'undefined') {
      const cs = new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'));
      comp = new Uint8Array(await new Response(cs).arrayBuffer());
    }
    out.push([name, raw, comp]);
  }
  return zipStore(out);
}

const CRC = (() => { const t = new Uint32Array(256); for (let n = 0; n < 256; n++) { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xEDB88320 ^ (c >>> 1) : c >>> 1; t[n] = c >>> 0; } return t; })();
function crc32(b) { let c = 0xFFFFFFFF; for (let i = 0; i < b.length; i++) c = CRC[(c ^ b[i]) & 255] ^ (c >>> 8); return (c ^ 0xFFFFFFFF) >>> 0; }

// Minimaler ZIP-Writer (Methode 0 = gespeichert), reicht für 3MF
function zipStore(files) {
  const enc = new TextEncoder(), chunks = [], central = []; let off = 0;
  const now = new Date(), dosDate = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const dosTime = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  for (const [name, input, compIn] of files) {
    const nb = enc.encode(name), raw = typeof input === 'string' ? enc.encode(input) : input, crc = crc32(raw);
    const comp = compIn && compIn.length < raw.length ? compIn : null, data = comp || raw, meth = comp ? 8 : 0;
    const h = new DataView(new ArrayBuffer(30));
    h.setUint32(0, 0x04034b50, true); h.setUint16(4, 20, true); h.setUint16(8, meth, true); h.setUint16(10, dosTime, true); h.setUint16(12, dosDate, true); h.setUint32(14, crc, true);
    h.setUint32(18, data.length, true); h.setUint32(22, raw.length, true); h.setUint16(26, nb.length, true);
    chunks.push(new Uint8Array(h.buffer), nb, data);
    const c = new DataView(new ArrayBuffer(46));
    c.setUint32(0, 0x02014b50, true); c.setUint16(4, 20, true); c.setUint16(6, 20, true); c.setUint16(10, meth, true); c.setUint16(12, dosTime, true); c.setUint16(14, dosDate, true); c.setUint32(16, crc, true);
    c.setUint32(20, data.length, true); c.setUint32(24, raw.length, true); c.setUint16(28, nb.length, true); c.setUint32(42, off, true);
    central.push(new Uint8Array(c.buffer), nb);
    off += 30 + nb.length + data.length;
  }
  const cdSize = central.reduce((s, a) => s + a.length, 0);
  const e = new DataView(new ArrayBuffer(22));
  e.setUint32(0, 0x06054b50, true); e.setUint16(8, files.length, true); e.setUint16(10, files.length, true);
  e.setUint32(12, cdSize, true); e.setUint32(16, off, true);
  const all = chunks.concat(central, [new Uint8Array(e.buffer)]);
  const out = new Uint8Array(all.reduce((s, a) => s + a.length, 0)); let o = 0;
  for (const a of all) { out.set(a, o); o += a.length; }
  return out;
}
